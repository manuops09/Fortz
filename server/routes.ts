import type { Express } from "express";
import { createServer, type Server } from "http";
import { WebSocketServer, WebSocket } from "ws";
import { storage } from "./storage";
import "./game-server";

// Extend WebSocket interface to include custom properties
declare module "ws" {
  interface WebSocket {
    playerId?: string;
  }
}

// Shape and leveling configuration (moved up for TypeScript compatibility)
const SHAPES = {
  CIRCLE: { size: 20, exp: 10, color: '#4CAF50', maxHealth: 50, healthBonus: undefined },
  TRIANGLE: { size: 25, exp: 20, color: '#FF9800', maxHealth: 100, healthBonus: undefined },
  STAR: { size: 30, exp: 50, color: '#9C27B0', maxHealth: 150, healthBonus: undefined },
  DIAMOND: { size: 35, exp: 80, color: '#00BCD4', maxHealth: 250, healthBonus: undefined },
  PLUS: { size: 18, exp: 0, color: '#00FF00', maxHealth: 30, healthBonus: 10 }, // Changed color to green
  PENTAGON: { size: 40, exp: 500, color: '#1E88E5', maxHealth: 200, healthBonus: undefined } // Increased exp to 500 (half level)
};

// Define an interface for Shape for better type safety
interface Shape {
  id: string;
  type: keyof typeof SHAPES;
  x: number;
  y: number;
  health: number;
  maxHealth: number;
  size: number;
  exp: number;
  color: string;
  healthBonus?: number;
  knockbackVX: number; // Added for knockback
  knockbackVY: number; // Added for knockback
}

// Define an interface for Wall
interface Wall {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Define an interface for Bullet
interface Bullet {
  id: string;
  playerId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  damage: number;
  range: number;
  distanceTraveled: number;
  color: string;
}

// Define an interface for Player
interface Player {
  id: string;
  clientId: string | null;
  x: number;
  y: number;
  angle: number;
  tankDirection: number;
  score: number;
  level: number;
  exp: number;
  name: string;
  health: number;
  maxHealth: number;
  shield: number;
  maxShield: number;
  velocityX?: number;
  velocityY?: number;
  tankVelocityX?: number;
  tankVelocityY?: number;
  lastWallDamageTime?: number;
}

// Define the GameState interface
interface GameState {
  players: { [id: string]: Player };
  shapes: Shape[];
  walls: Wall[];
  bullets: Bullet[];
  gameWidth: number;
  gameHeight: number;
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Game state
  const gameState: GameState = {
    players: {},
    shapes: [],
    walls: [],
    bullets: [],
    gameWidth: 4500,
    gameHeight: 4500
  };

  // Game constants
  const MOVEMENT_SPEED = 6; // Increased from 3 to make tanks faster
  const KNOCKBACK_FORCE = 0.75;
  const playerSize = 72; // Tank size constant to match client-side TANK_SIZE - back to original

  const MAX_SHAPES = 0; // Removed all shapes
  const WALL_THICKNESS = 30; // This constant is defined but not used in createWalls. It was likely intended for a different purpose.
  const SHAPE_RESPAWN_DELAY = 10000; // 10 seconds

  // Bullet constants
  const BULLET_SPEED = 12; // Reduced from 18 to make bullets exit gun slower
  const BULLET_DAMAGE = 25;
  const BULLET_RANGE = 800; // Doubled from 400
  const BULLET_SIZE = 4;

  // Create a new bullet
  function createBullet(playerId: string, x: number, y: number, angle: number): Bullet {
    return {
      id: generateId(),
      playerId,
      x,
      y,
      vx: Math.cos(angle) * BULLET_SPEED,
      vy: Math.sin(angle) * BULLET_SPEED,
      angle,
      damage: BULLET_DAMAGE,
      range: BULLET_RANGE,
      distanceTraveled: 0,
      color: '#FFD700' // Gold color
    };
  }

  // Utility functions
  function generateId() {
    return Math.random().toString(36).substr(2, 9);
  }

  function distance(pos1: any, pos2: any) {
    const dx = pos1.x - pos2.x;
    const dy = pos1.y - pos2.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function checkCollision(obj1: any, obj2: any, size1: number, size2: number) {
    const dist = distance(obj1, obj2);
    const combinedRadius = (size1 + size2) / 2;
    // More precise collision detection - objects must actually touch
    return dist <= combinedRadius;
  }

  // Simplified wall collision detection for better performance
  function calculateWallCollision(player: any, velocityX: number, velocityY: number, playerSize: number) {
    // Simple collision response - just stop movement when hitting walls
    return { vx: 0, vy: 0, wallHit: false };
  }

  // Helper function to calculate pushback from world boundaries
  function calculateBoundaryPushback(playerX: number, playerY: number, nextX: number, nextY: number, playerSize: number) {
    let pushbackVX = 0;
    let pushbackVY = 0;

    if (nextX - playerSize / 2 < 0) { // Hit left boundary
      pushbackVX += KNOCKBACK_FORCE;
    }
    if (nextX + playerSize / 2 > gameState.gameWidth) { // Hit right boundary
      pushbackVX -= KNOCKBACK_FORCE;
    }
    if (nextY - playerSize / 2 < 0) { // Hit top boundary
      pushbackVY += KNOCKBACK_FORCE;
    }
    if (nextY + playerSize / 2 > gameState.gameHeight) { // Hit bottom boundary
      pushbackVY -= KNOCKBACK_FORCE;
    }

    return { vx: pushbackVX, vy: pushbackVY };
  }

  // Helper function to calculate wall bounce physics
  function calculateWallBounce(player: any, nextX: number, nextY: number, playerSize: number) {
    const BOUNCE_DAMPING = 0.8; // Energy retention on bounce (higher = more elastic)
    const BOUNCE_FORCE = 15; // Additional push-back force (like a ball bouncing)

    let bounceVX = 0;
    let bounceVY = 0;
    let safeX = player.x;
    let safeY = player.y;

    // Check which walls we're colliding with
    for (const wall of gameState.walls) {
      const wallLeft = wall.x;
      const wallRight = wall.x + wall.width;
      const wallTop = wall.y;
      const wallBottom = wall.y + wall.height;

      // Check if player would be inside this wall
      if (nextX + playerSize / 2 > wallLeft &&
          nextX - playerSize / 2 < wallRight &&
          nextY + playerSize / 2 > wallTop &&
          nextY - playerSize / 2 < wallBottom) {

        // Determine which side of the wall we hit
        const overlapLeft = (nextX + playerSize / 2) - wallLeft;
        const overlapRight = wallRight - (nextX - playerSize / 2);
        const overlapTop = (nextY + playerSize / 2) - wallTop;
        const overlapBottom = wallBottom - (nextY - playerSize / 2);

        // Find the smallest overlap to determine collision side
        const minOverlapH = Math.min(overlapLeft, overlapRight);
        const minOverlapV = Math.min(overlapTop, overlapBottom);

        if (minOverlapH < minOverlapV) {
          // Horizontal collision (left or right wall)
          if (overlapLeft < overlapRight) {
            // Hit left side of wall - bounce to the left
            safeX = wallLeft - playerSize / 2 - 3;
            // Reverse and amplify horizontal velocity for ball-like bounce
            const bounceSpeed = Math.abs(player.velocityX || 0) * BOUNCE_DAMPING + BOUNCE_FORCE;
            bounceVX = -bounceSpeed;
          } else {
            // Hit right side of wall - bounce to the right
            safeX = wallRight + playerSize / 2 + 3;
            // Reverse and amplify horizontal velocity for ball-like bounce
            const bounceSpeed = Math.abs(player.velocityX || 0) * BOUNCE_DAMPING + BOUNCE_FORCE;
            bounceVX = bounceSpeed;
          }
        } else {
          // Vertical collision (top or bottom wall)
          if (overlapTop < overlapBottom) {
            // Hit top side of wall - bounce upward
            safeY = wallTop - playerSize / 2 - 3;
            // Reverse and amplify vertical velocity for ball-like bounce
            const bounceSpeed = Math.abs(player.velocityY || 0) * BOUNCE_DAMPING + BOUNCE_FORCE;
            bounceVY = -bounceSpeed;
          } else {
            // Hit bottom side of wall - bounce downward
            safeY = wallBottom + playerSize / 2 + 3;
            // Reverse and amplify vertical velocity for ball-like bounce
            const bounceSpeed = Math.abs(player.velocityY || 0) * BOUNCE_DAMPING + BOUNCE_FORCE;
            bounceVY = bounceSpeed;
          }
        }
      }
    }

    return {
      x: safeX,
      y: safeY,
      vx: bounceVX,
      vy: bounceVY
    };
  }

  // Helper function to calculate wall sliding physics
  function calculateWallSlide(player: any, nextX: number, nextY: number, playerSize: number) {
    // This function handles the physics when a player slides along walls
    let slideVX = 0;
    let slideVY = 0;

    // Apply basic sliding physics along walls
    const friction = 0.8;

    // If there's existing velocity, apply friction
    if (player.velocityX) {
      slideVX = player.velocityX * friction;
    }
    if (player.velocityY) {
      slideVY = player.velocityY * friction;
    }

    return { vx: slideVX, vy: slideVY };
  }

  // Helper function to find a safe position when colliding with a wall
  function findSafePosition(currentX: number, currentY: number, nextX: number, nextY: number, playerSize: number) {
    let safeX = nextX;
    let safeY = nextY;

    for (const wall of gameState.walls) {
      const wallLeft = wall.x;
      const wallRight = wall.x + wall.width;
      const wallTop = wall.y;
      const wallBottom = wall.y + wall.height;

      // Check for collision with this wall
      if (safeX + playerSize / 2 > wallLeft &&
          safeX - playerSize / 2 < wallRight &&
          safeY + playerSize / 2 > wallTop &&
          safeY - playerSize / 2 < wallBottom) {

        // Determine the closest point on the wall to the player's next position
        // and move the player just outside that wall segment.

        // If moving right and colliding with left wall edge
        if (nextX > currentX && safeX + playerSize / 2 > wallLeft && currentX + playerSize / 2 <= wallLeft) {
          safeX = Math.max(safeX, wallLeft - playerSize / 2);
        }
        // If moving left and colliding with right wall edge
        if (nextX < currentX && safeX - playerSize / 2 < wallRight && currentX - playerSize / 2 >= wallRight) {
          safeX = Math.min(safeX, wallRight + playerSize / 2);
        }
        // If moving down and colliding with top wall edge
        if (nextY > currentY && safeY + playerSize / 2 > wallTop && currentY + playerSize / 2 <= wallTop) {
          safeY = Math.max(safeY, wallTop - playerSize / 2);
        }
        // If moving up and colliding with bottom wall edge
        if (nextY < currentY && safeY - playerSize / 2 < wallBottom && currentY - playerSize / 2 >= wallBottom) {
          safeY = Math.min(safeY, wallBottom + playerSize / 2);
        }
      }
    }
    return { x: safeX, y: safeY };
  }


  // Create a new player
  function createPlayer(id: string, x: number | null = null, y: number | null = null) {
    let playerX = x;
    let playerY = y;

    // If no position specified, find a safe spawn position
    if (playerX === null || playerY === null) {
      let attempts = 0;
      const maxAttempts = 500; // Increased attempts for better spawn success

      do {
        // Generate random position with proper margins from edges
        playerX = Math.random() * (gameState.gameWidth - playerSize) + playerSize / 2;
        playerY = Math.random() * (gameState.gameHeight - playerSize) + playerSize / 2;
        attempts++;
      } while (checkWallCollision(playerX, playerY, playerSize) && attempts < maxAttempts);

      // If we still couldn't find a safe spot, try predefined safe zones
      if (attempts >= maxAttempts) {
        const safeZones = [
          { x: gameState.gameWidth / 2, y: gameState.gameHeight / 2 }, // Center
          { x: gameState.gameWidth * 0.25, y: gameState.gameHeight * 0.25 }, // Top-left quadrant
          { x: gameState.gameWidth * 0.75, y: gameState.gameHeight * 0.25 }, // Top-right quadrant
          { x: gameState.gameWidth * 0.25, y: gameState.gameHeight * 0.75 }, // Bottom-left quadrant
          { x: gameState.gameWidth * 0.75, y: gameState.gameHeight * 0.75 }, // Bottom-right quadrant
          { x: gameState.gameWidth * 0.1, y: gameState.gameHeight * 0.1 }, // Far corners
          { x: gameState.gameWidth * 0.9, y: gameState.gameHeight * 0.9 },
          { x: gameState.gameWidth * 0.1, y: gameState.gameHeight * 0.9 },
          { x: gameState.gameWidth * 0.9, y: gameState.gameHeight * 0.1 }
        ];

        // Try each safe zone until we find one without walls
        let foundSafeZone = false;
        for (const zone of safeZones) {
          if (!checkWallCollision(zone.x, zone.y, playerSize)) {
            playerX = zone.x;
            playerY = zone.y;
            foundSafeZone = true;
            break;
          }
        }

        // Last resort: spawn in the very center and push out of any walls
        if (!foundSafeZone) {
          playerX = gameState.gameWidth / 2;
          playerY = gameState.gameHeight / 2;

          // If even the center has walls, find the nearest open space
          if (checkWallCollision(playerX!, playerY!, playerSize)) {
            // Spiral outward from center to find open space
            let radius = playerSize;
            const maxRadius = Math.min(gameState.gameWidth, gameState.gameHeight) / 2;

            while (radius < maxRadius) {
              const angleStep = Math.PI / 8; // 8 directions
              for (let angle = 0; angle < Math.PI * 2; angle += angleStep) {
                const testX: number = playerX! + Math.cos(angle) * radius;
                const testY: number = playerY! + Math.sin(angle) * radius;

                // Check bounds and wall collision
                if (testX >= playerSize / 2 && testX <= gameState.gameWidth - playerSize / 2 &&
                    testY >= playerSize / 2 && testY <= gameState.gameHeight - playerSize / 2 &&
                    !checkWallCollision(testX, testY, playerSize)) {
                  playerX = testX;
                  playerY = testY;
                  foundSafeZone = true;
                  break;
                }
              }
              if (foundSafeZone) break;
              radius += playerSize / 2;
            }
          }
        }
      }

      // Final safety check - ensure position is within bounds
      playerX = Math.max(playerSize / 2, Math.min(gameState.gameWidth - playerSize / 2, playerX!));
      playerY = Math.max(playerSize / 2, Math.min(gameState.gameHeight - playerSize / 2, playerY!));
    }

    return {
      id: id,
      x: playerX,
      y: playerY,
      angle: 0,
      tankDirection: 0, // Start facing up
      score: 0,
      level: 1,
      exp: 0,
      name: id.substring(0, 8),
      clientId: null, // Will be set when assigned
      health: 100,
      maxHealth: 100,
      shield: 100,
      maxShield: 100
    };
  }

  // Create a new shape
  function createShape(): Shape {
    const shapeTypes = Object.keys(SHAPES) as (keyof typeof SHAPES)[];

    // Check if pentagon already exists (only one allowed at a time)
    const pentagonExists = gameState.shapes.some(shape => shape.type === 'PENTAGON');

    // Determine if we need more diamonds in the central fortress
    const diamondsInCenter = gameState.shapes.filter(shape =>
      shape.type === 'DIAMOND' &&
      shape.x >= 1830 && shape.x <= 2670 &&
      shape.y >= 1830 && shape.y <= 2670
    ).length;

    const needsDiamond = diamondsInCenter < 3;
    const needsPentagon = !pentagonExists && Math.random() < 0.1; // 10% chance to spawn pentagon if none exists

    let type: keyof typeof SHAPES;
    let x: number, y: number;
    let attempts = 0;
    const maxAttempts = 100;

    if (needsPentagon) {
      // Force spawn pentagon in central fortress ONLY
      type = 'PENTAGON';
      do {
        // Spawn only within the central fortress walls (inside the rectangle)
        x = 1860 + Math.random() * 780; // 1860-2640 range (inside walls)
        y = 1860 + Math.random() * 780; // 1860-2640 range (inside walls)
        attempts++;
      } while (checkWallCollision(x, y, SHAPES.PENTAGON.size) && attempts < maxAttempts);

      // Fallback to center if no safe spot found
      if (attempts >= maxAttempts) {
        x = 2250; // Center of fortress
        y = 2250;
      }
    } else if (needsDiamond) {
      // Force spawn diamond in central fortress
      type = 'DIAMOND';
      do {
        // Spawn only within the central fortress walls (inside the rectangle)
        x = 1860 + Math.random() * 780; // 1860-2640 range (inside walls)
        y = 1860 + Math.random() * 780; // 1860-2640 range (inside walls)
        attempts++;
      } while (checkWallCollision(x, y, SHAPES.DIAMOND.size) && attempts < maxAttempts);

      // Fallback to center if no safe spot found
      if (attempts >= maxAttempts) {
        x = 2250; // Center of fortress
        y = 2250;
      }
    } else {
      // Spawn other shapes outside central fortress (excluding pentagon)
      const nonSpecialTypes = shapeTypes.filter(t => t !== 'DIAMOND' && t !== 'PENTAGON');
      type = nonSpecialTypes[Math.floor(Math.random() * nonSpecialTypes.length)];

      do {
        x = 50 + Math.random() * (gameState.gameWidth - 100);
        y = 50 + Math.random() * (gameState.gameHeight - 100);
        attempts++;

        // Ensure we're NOT in the central fortress area
        const isInCentralFortress = x >= 1800 && x <= 2700 && y >= 1800 && y <= 2700;
        if (isInCentralFortress) {
          continue; // Try again if in central fortress
        }

      } while (checkWallCollision(x, y, SHAPES[type].size) && attempts < maxAttempts);

      // Fallback to a safe area outside the fortress
      if (attempts >= maxAttempts) {
        x = 500;
        y = 500;
      }
    }

    const shapeConfig = SHAPES[type];
    const shape: Shape = { // Explicitly type as Shape
      id: generateId(),
      type,
      x,
      y,
      size: shapeConfig.size,
      health: shapeConfig.maxHealth,
      maxHealth: shapeConfig.maxHealth,
      exp: shapeConfig.exp,
      color: shapeConfig.color,
      healthBonus: shapeConfig.healthBonus,
      knockbackVX: 0, // Initialize knockback velocity X
      knockbackVY: 0  // Initialize knockback velocity Y
    };
    return shape;
  }

  // Spawn shapes if needed
  function spawnShapes() {
    // Ensure initial shapes are spawned respecting the MAX_SHAPES limit
    while (gameState.shapes.length < MAX_SHAPES) {
      gameState.shapes.push(createShape());
    }
  }

  // Initialize walls (now replaced with hexagon obstacles)
  function initializeWalls() {
    const HEXAGON_SIZE = 40; // Match ground hexagon size exactly
    const hexWidth = HEXAGON_SIZE * Math.sqrt(3); // Horizontal spacing
    const vertSpacing = HEXAGON_SIZE * 2 * 0.75; // Vertical spacing (matches client)

    // Helper function to snap position to hexagon grid (matching client drawGrid logic)
    function snapToHexGrid(x: number, y: number): { x: number, y: number } {
      // Calculate which row this y position is in
      const row = Math.round(y / vertSpacing);

      // Calculate column offset based on row (every other row is offset by half hexWidth)
      const offsetX = (row % 2 === 0) ? 0 : hexWidth / 2;

      // Calculate which column this x position is in
      const col = Math.round((x - offsetX) / hexWidth);

      // Calculate the actual grid position (center of hexagon)
      const gridX = col * hexWidth + offsetX;
      const gridY = row * vertSpacing;

      return { x: gridX, y: gridY };
    }

    // Create hexagon obstacles at strategic positions, snapped to grid
    const wallPositions = [
      // Central hexagon cluster - expanded
      { x: 2250, y: 2250 },
      { x: 2250 + hexWidth, y: 2250 }, { x: 2250 - hexWidth, y: 2250 },
      { x: 2250, y: 2250 + vertSpacing }, { x: 2250, y: 2250 - vertSpacing },

      // Corner hexagon clusters - expanded patterns
      { x: 800, y: 800 }, { x: 800 + hexWidth, y: 800 }, { x: 800, y: 800 + vertSpacing },
      { x: 3700, y: 800 }, { x: 3700 - hexWidth, y: 800 }, { x: 3700, y: 800 + vertSpacing },
      { x: 800, y: 3700 }, { x: 800 + hexWidth, y: 3700 }, { x: 800, y: 3700 - vertSpacing },
      { x: 3700, y: 3700 }, { x: 3700 - hexWidth, y: 3700 }, { x: 3700, y: 3700 - vertSpacing },

      // Mid-edge hexagon clusters - expanded
      { x: 2250, y: 800 }, { x: 2250 + hexWidth, y: 800 }, { x: 2250 - hexWidth, y: 800 },
      { x: 2250, y: 3700 }, { x: 2250 + hexWidth, y: 3700 }, { x: 2250 - hexWidth, y: 3700 },
      { x: 800, y: 2250 }, { x: 800, y: 2250 + vertSpacing }, { x: 800, y: 2250 - vertSpacing },
      { x: 3700, y: 2250 }, { x: 3700, y: 2250 + vertSpacing }, { x: 3700, y: 2250 - vertSpacing },

      // Cross patterns
      { x: 1200, y: 1200 }, { x: 1200 + hexWidth, y: 1200 }, { x: 1200 - hexWidth, y: 1200 },
      { x: 1200, y: 1200 + vertSpacing }, { x: 1200, y: 1200 - vertSpacing },
      { x: 3300, y: 1200 }, { x: 3300 + hexWidth, y: 1200 }, { x: 3300 - hexWidth, y: 1200 },
      { x: 3300, y: 1200 + vertSpacing }, { x: 3300, y: 1200 - vertSpacing },
      { x: 1200, y: 3300 }, { x: 1200 + hexWidth, y: 3300 }, { x: 1200 - hexWidth, y: 3300 },
      { x: 1200, y: 3300 + vertSpacing }, { x: 1200, y: 3300 - vertSpacing },
      { x: 3300, y: 3300 }, { x: 3300 + hexWidth, y: 3300 }, { x: 3300 - hexWidth, y: 3300 },
      { x: 3300, y: 3300 + vertSpacing }, { x: 3300, y: 3300 - vertSpacing },

      // Scattered hexagon obstacles
      { x: 1500, y: 1500 }, { x: 3000, y: 1500 }, { x: 1500, y: 3000 }, { x: 3000, y: 3000 },

      // Horizontal line formations (using proper hexWidth spacing)
      { x: 500, y: 1200 }, { x: 500 + hexWidth, y: 1200 }, { x: 500 + hexWidth * 2, y: 1200 }, 
      { x: 500 + hexWidth * 3, y: 1200 }, { x: 500 + hexWidth * 4, y: 1200 }, 
      { x: 500 + hexWidth * 5, y: 1200 }, { x: 500 + hexWidth * 6, y: 1200 },

      { x: 600, y: 2800 }, { x: 600 + hexWidth, y: 2800 }, { x: 600 + hexWidth * 2, y: 2800 },
      { x: 600 + hexWidth * 3, y: 2800 }, { x: 600 + hexWidth * 4, y: 2800 },

      { x: 3000, y: 2500 }, { x: 3000 + hexWidth, y: 2500 }, { x: 3000 + hexWidth * 2, y: 2500 }, 
      { x: 3000 + hexWidth * 3, y: 2500 }, { x: 3000 + hexWidth * 4, y: 2500 }, 
      { x: 3000 + hexWidth * 5, y: 2500 },

      { x: 1200, y: 3500 }, { x: 1200 + hexWidth, y: 3500 }, { x: 1200 + hexWidth * 2, y: 3500 }, 
      { x: 1200 + hexWidth * 3, y: 3500 }, { x: 1200 + hexWidth * 4, y: 3500 }, 
      { x: 1200 + hexWidth * 5, y: 3500 }, { x: 1200 + hexWidth * 6, y: 3500 },

      { x: 2000, y: 600 }, { x: 2000 + hexWidth, y: 600 }, { x: 2000 + hexWidth * 2, y: 600 },
      { x: 2000 + hexWidth * 3, y: 600 }, { x: 2000 + hexWidth * 4, y: 600 },

      // Vertical line formations (using proper vertSpacing)
      { x: 1800, y: 500 }, { x: 1800, y: 500 + vertSpacing }, { x: 1800, y: 500 + vertSpacing * 2 }, 
      { x: 1800, y: 500 + vertSpacing * 3 }, { x: 1800, y: 500 + vertSpacing * 4 }, 
      { x: 1800, y: 500 + vertSpacing * 5 },

      { x: 600, y: 1800 }, { x: 600, y: 1800 + vertSpacing }, { x: 600, y: 1800 + vertSpacing * 2 },
      { x: 600, y: 1800 + vertSpacing * 3 }, { x: 600, y: 1800 + vertSpacing * 4 },

      { x: 3200, y: 1500 }, { x: 3200, y: 1500 + vertSpacing }, { x: 3200, y: 1500 + vertSpacing * 2 }, 
      { x: 3200, y: 1500 + vertSpacing * 3 }, { x: 3200, y: 1500 + vertSpacing * 4 }, 
      { x: 3200, y: 1500 + vertSpacing * 5 },

      { x: 2800, y: 3200 }, { x: 2800, y: 3200 + vertSpacing }, { x: 2800, y: 3200 + vertSpacing * 2 }, 
      { x: 2800, y: 3200 + vertSpacing * 3 }, { x: 2800, y: 3200 + vertSpacing * 4 }, 
      { x: 2800, y: 3200 + vertSpacing * 5 },

      { x: 4000, y: 2000 }, { x: 4000, y: 2000 + vertSpacing }, { x: 4000, y: 2000 + vertSpacing * 2 },
      { x: 4000, y: 2000 + vertSpacing * 3 }, { x: 4000, y: 2000 + vertSpacing * 4 },

      // Diagonal line formations (using both hexWidth and vertSpacing)
      { x: 1000, y: 2000 }, { x: 1000 + hexWidth, y: 2000 + vertSpacing }, 
      { x: 1000 + hexWidth * 2, y: 2000 + vertSpacing * 2 }, { x: 1000 + hexWidth * 3, y: 2000 + vertSpacing * 3 }, 
      { x: 1000 + hexWidth * 4, y: 2000 + vertSpacing * 4 }, { x: 1000 + hexWidth * 5, y: 2000 + vertSpacing * 5 },

      { x: 3300, y: 3000 }, { x: 3300 - hexWidth, y: 3000 + vertSpacing }, 
      { x: 3300 - hexWidth * 2, y: 3000 + vertSpacing * 2 }, { x: 3300 - hexWidth * 3, y: 3000 + vertSpacing * 3 }, 
      { x: 3300 - hexWidth * 4, y: 3000 + vertSpacing * 4 },

      { x: 3500, y: 600 }, { x: 3500 - hexWidth, y: 600 + vertSpacing },
      { x: 3500 - hexWidth * 2, y: 600 + vertSpacing * 2 }, { x: 3500 - hexWidth * 3, y: 600 + vertSpacing * 3 },

      { x: 500, y: 3800 }, { x: 500 + hexWidth, y: 3800 - vertSpacing },
      { x: 500 + hexWidth * 2, y: 3800 - vertSpacing * 2 }, { x: 500 + hexWidth * 3, y: 3800 - vertSpacing * 3 },

      // Zigzag patterns
      { x: 1600, y: 2200 }, { x: 1600 + hexWidth, y: 2200 }, { x: 1600 + hexWidth, y: 2200 + vertSpacing },
      { x: 1600 + hexWidth * 2, y: 2200 + vertSpacing }, { x: 1600 + hexWidth * 2, y: 2200 + vertSpacing * 2 },
      { x: 1600 + hexWidth * 3, y: 2200 + vertSpacing * 2 },

      { x: 2600, y: 1400 }, { x: 2600 + hexWidth, y: 1400 }, { x: 2600 + hexWidth, y: 1400 + vertSpacing },
      { x: 2600 + hexWidth * 2, y: 1400 + vertSpacing }, { x: 2600 + hexWidth * 2, y: 1400 + vertSpacing * 2 },

      // L-shaped formations
      { x: 400, y: 600 }, { x: 400 + hexWidth, y: 600 }, { x: 400 + hexWidth * 2, y: 600 },
      { x: 400, y: 600 + vertSpacing }, { x: 400, y: 600 + vertSpacing * 2 },

      { x: 4000, y: 4000 }, { x: 4000 - hexWidth, y: 4000 }, { x: 4000 - hexWidth * 2, y: 4000 },
      { x: 4000, y: 4000 - vertSpacing }, { x: 4000, y: 4000 - vertSpacing * 2 },

      // Additional scattered obstacles for variety
      { x: 900, y: 1600 }, { x: 1700, y: 900 }, { x: 2400, y: 3600 },
      { x: 3400, y: 2700 }, { x: 2100, y: 1700 }, { x: 3100, y: 900 }
    ];

    // Snap all positions to the hexagon grid and use hexagon center as position
    const walls = wallPositions.map(pos => {
      const snapped = snapToHexGrid(pos.x, pos.y);
      // Store the center position of the hexagon, with width/height as the hexagon size
      return {
        x: snapped.x - HEXAGON_SIZE, // Offset to make x,y the top-left corner for collision
        y: snapped.y - HEXAGON_SIZE,
        width: HEXAGON_SIZE * 2,
        height: HEXAGON_SIZE * 2
      };
    });

    gameState.walls = walls;
  }


  // Check collision with walls
  function checkWallCollision(player: any, x: number, y: number, size: number): boolean;
  function checkWallCollision(x: number, y: number, size: number): boolean;
  function checkWallCollision(playerOrX: any, xOrY?: number, yOrSize?: number, size?: number): boolean {
    let x: number, y: number, checkSize: number;

    if (typeof playerOrX === 'object' && playerOrX !== null) {
      // Called with player object
      x = xOrY!;
      y = yOrSize!;
      checkSize = size!;
    } else {
      // Called with coordinates
      x = playerOrX;
      y = xOrY!;
      checkSize = yOrSize!;
    }

    const shapeRadius = checkSize / 2; // Assuming size is diameter

    for (const wall of gameState.walls) {
      // Check for overlap using AABB (Axis-Aligned Bounding Box)
      if (x + shapeRadius > wall.x &&
          x - shapeRadius < wall.x + wall.width &&
          y + shapeRadius > wall.y &&
          y - shapeRadius < wall.y + wall.height) {
        return true; // Collision detected
      }
    }
    return false; // No collision
  }

  // Helper function to check if a position would place a shape inside a wall
  function isPositionInWall(x: number, y: number, shapeSize: number): boolean {
    const shapeRadius = shapeSize / 2;

    for (const wall of gameState.walls) {
      // Check if the shape would overlap with this wall
      if (x + shapeRadius > wall.x &&
          x - shapeRadius < wall.x + wall.width &&
          y + shapeRadius > wall.y &&
          y - shapeRadius < wall.y + wall.height) {
        return true; // Position is inside a wall
      }
    }
    return false; // Position is safe
  }

  const httpServer = createServer(app);

  // WebSocket server setup
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws: WebSocket) => {
    console.log('Player connected');

    const playerId = generateId();
    const clientId = generateId(); // Generate a unique ID for this client connection

    // Store the websocket reference on the player for proper cleanup
    ws.playerId = playerId;

    gameState.players[playerId] = createPlayer(playerId);
    gameState.players[playerId].clientId = clientId; // Assign the client ID to the player

    // Spawn shapes if needed
    spawnShapes();

    // Create walls if they don't exist
    if (gameState.walls.length === 0) {
      initializeWalls();
    }

    // Send initial game state to new player
    ws.send(JSON.stringify({
      type: 'gameState',
      players: gameState.players,
      shapes: gameState.shapes,
      walls: gameState.walls,
      bullets: gameState.bullets,
      gameWidth: gameState.gameWidth,
      gameHeight: gameState.gameHeight,
      playerId: playerId,
      clientId: clientId // Send clientId to the client
    }));

    // Immediately broadcast new player to all other clients so they can see the tank
    wss.clients.forEach(client => {
      if (client.readyState === WebSocket.OPEN && client !== ws) {
        client.send(JSON.stringify({
          type: 'playerJoined',
          player: gameState.players[playerId]
        }));
      }
    });

    ws.on('message', (data) => {
      try {
        // Ensure data is parsed correctly as it might be a buffer
        const message = JSON.parse(data.toString());

        switch (message.type) {
          case 'playerMove':
            if (!playerId || !gameState.players[playerId]) break;

            const player = gameState.players[playerId];
            const keys = message.keys || {};
            const mouseAngle = message.mouseAngle || 0;
            const isSprinting = message.isSprinting || false;

            // Update player angle
            player.angle = mouseAngle;

            // Initialize tank physics properties if not exist
            if (!player.tankVelocityX) player.tankVelocityX = 0;
            if (!player.tankVelocityY) player.tankVelocityY = 0;

            // Tank physics constants
            const TANK_ACCELERATION = 0.4;
            const TANK_DECELERATION = 0.85;
            const TANK_MAX_SPEED = 6;
            const TANK_SPRINT_MAX_SPEED = 10.8;

            // Movement input processing
            let inputX = 0, inputY = 0;
            let tankDirection = player.tankDirection || 0; // Default to facing up

            const wPressed = keys['w'] || keys['ArrowUp'] || keys['KeyW'];
            const sPressed = keys['s'] || keys['ArrowDown'] || keys['KeyS'];
            const aPressed = keys['a'] || keys['ArrowLeft'] || keys['KeyA'];
            const dPressed = keys['d'] || keys['ArrowRight'] || keys['KeyD'];

            // Calculate input direction
            if (wPressed) inputY -= 1;
            if (sPressed) inputY += 1;
            if (aPressed) inputX -= 1;
            if (dPressed) inputX += 1;

            // Normalize diagonal movement
            if (inputX !== 0 && inputY !== 0) {
              const length = Math.sqrt(inputX * inputX + inputY * inputY);
              inputX /= length;
              inputY /= length;
            }

            // Calculate tank direction based on movement input (8-directional)
            if (inputY < 0 && inputX < 0) {
              tankDirection = 7; // Northwest
            } else if (inputY < 0 && inputX > 0) {
              tankDirection = 1; // Northeast
            } else if (inputY > 0 && inputX < 0) {
              tankDirection = 5; // Southwest
            } else if (inputY > 0 && inputX > 0) {
              tankDirection = 3; // Southeast
            } else if (inputY < 0 && inputX === 0) {
              tankDirection = 0; // Up
            } else if (inputY > 0 && inputX === 0) {
              tankDirection = 4; // Down
            } else if (inputY === 0 && inputX < 0) {
              tankDirection = 6; // Left
            } else if (inputY === 0 && inputX > 0) {
              tankDirection = 2; // Right
            }

            // Update tank direction only when moving
            if (inputX !== 0 || inputY !== 0) {
              player.tankDirection = tankDirection;
            }

            // Apply sliding physics
            const maxSpeed = isSprinting ? TANK_SPRINT_MAX_SPEED : TANK_MAX_SPEED;

            if (inputX !== 0 || inputY !== 0) {
              // Accelerate towards input direction
              const targetVelocityX = inputX * maxSpeed;
              const targetVelocityY = inputY * maxSpeed;

              player.tankVelocityX += (targetVelocityX - player.tankVelocityX) * TANK_ACCELERATION;
              player.tankVelocityY += (targetVelocityY - player.tankVelocityY) * TANK_ACCELERATION;
            } else {
              // Apply friction/deceleration when no input
              player.tankVelocityX *= TANK_DECELERATION;
              player.tankVelocityY *= TANK_DECELERATION;

              // Stop very small movements
              if (Math.abs(player.tankVelocityX) < 0.1) player.tankVelocityX = 0;
              if (Math.abs(player.tankVelocityY) < 0.1) player.tankVelocityY = 0;
            }

            // Limit maximum velocity
            const currentSpeed = Math.sqrt(player.tankVelocityX * player.tankVelocityX + player.tankVelocityY * player.tankVelocityY);
            if (currentSpeed > maxSpeed) {
              player.tankVelocityX = (player.tankVelocityX / currentSpeed) * maxSpeed;
              player.tankVelocityY = (player.tankVelocityY / currentSpeed) * maxSpeed;
            }

            // Use velocity for movement
            let dx = player.tankVelocityX;
            let dy = player.tankVelocityY;

            // Calculate next position
            let nextX = player.x + dx;
            let nextY = player.y + dy;

            // Check boundary collision first
            nextX = Math.max(playerSize / 2, Math.min(gameState.gameWidth - playerSize / 2, nextX));
            nextY = Math.max(playerSize / 2, Math.min(gameState.gameHeight - playerSize / 2, nextY));

            // Initialize velocity if not exists
            if (!player.velocityX) player.velocityX = 0;
            if (!player.velocityY) player.velocityY = 0;

            // Store current velocity
            player.velocityX = dx;
            player.velocityY = dy;

            // Wall collision with damage cooldown
            if (checkWallCollision(nextX, nextY, playerSize)) {
              const WALL_DAMAGE = 10;
              const WALL_DAMAGE_COOLDOWN = 100; // 0.1 seconds in milliseconds
              const currentTime = Date.now();

              // Initialize lastWallDamageTime if not exists
              if (!player.lastWallDamageTime) {
                player.lastWallDamageTime = 0;
              }

              // Only apply damage if cooldown has passed
              if (currentTime - player.lastWallDamageTime >= WALL_DAMAGE_COOLDOWN) {
                // Apply damage to shield first, then health
                if (player.shield > 0) {
                  const shieldDamage = Math.min(WALL_DAMAGE, player.shield);
                  player.shield -= shieldDamage;
                  const healthDamage = WALL_DAMAGE - shieldDamage;
                  if (healthDamage > 0) {
                    player.health -= healthDamage;
                  }
                } else {
                  player.health -= WALL_DAMAGE;
                }

                // Ensure values don't go below 0
                player.health = Math.max(0, player.health);
                player.shield = Math.max(0, player.shield);

                // Update last damage time
                player.lastWallDamageTime = currentTime;

                // Broadcast wall damage to all clients
                wss.clients.forEach(client => {
                  if (client.readyState === WebSocket.OPEN) {
                    client.send(JSON.stringify({
                      type: 'playerDamaged',
                      playerId: playerId,
                      damage: WALL_DAMAGE,
                      health: player.health,
                      shield: player.shield,
                      reason: 'wall'
                    }));
                  }
                });
              }

              // Calculate bounce and pushback from wall collision
              const wallBounce = calculateWallBounce(player, nextX, nextY, playerSize);
              nextX = wallBounce.x;
              nextY = wallBounce.y;
              player.velocityX = wallBounce.vx;
              player.velocityY = wallBounce.vy;

              // Apply stronger pushback force to prevent sticking to walls
              const boundaryPushback = calculateBoundaryPushback(player.x, player.y, nextX, nextY, playerSize);
              player.velocityX += boundaryPushback.vx;
              player.velocityY += boundaryPushback.vy;

              // Reset tank physics velocity to prevent sliding effect after collision
              player.tankVelocityX = 0;
              player.tankVelocityY = 0;
            }

            // Update player position directly
            player.x = nextX;
            player.y = nextY;

            // Broadcast player update
            wss.clients.forEach(client => {
              if (client.readyState === WebSocket.OPEN) {
                client.send(JSON.stringify({
                  type: 'playerUpdate',
                  id: playerId,
                  x: player.x,
                  y: player.y,
                  angle: player.angle,
                  tankDirection: player.tankDirection
                }));
              }
            });
            break;

          case 'playerShoot':
            if (!playerId || !gameState.players[playerId]) break;

            const shootingPlayer = gameState.players[playerId];
            const shootAngle = message.angle || shootingPlayer.angle;

            // Create single bullet from center gun
            const gunLength = 25; // Reduced distance to spawn bullet closer to weapon tip

            // Single centered bullet
            const bulletStartX = shootingPlayer.x + Math.cos(shootAngle) * gunLength;
            const bulletStartY = shootingPlayer.y + Math.sin(shootAngle) * gunLength;
            const bullet = createBullet(playerId, bulletStartX, bulletStartY, shootAngle);
            gameState.bullets.push(bullet);

            // Apply knockback to the shooting player
            const SHOOT_KNOCKBACK_FORCE = 1.28; // Knockback strength (reduced by 60% from 3.2)
            const knockbackAngle = shootAngle + Math.PI; // Opposite direction of shot

            // Initialize velocity if not exists
            if (!shootingPlayer.velocityX) shootingPlayer.velocityX = 0;
            if (!shootingPlayer.velocityY) shootingPlayer.velocityY = 0;
            if (!shootingPlayer.tankVelocityX) shootingPlayer.tankVelocityX = 0;
            if (!shootingPlayer.tankVelocityY) shootingPlayer.tankVelocityY = 0;

            // Apply knockback to both velocity systems
            shootingPlayer.velocityX += Math.cos(knockbackAngle) * SHOOT_KNOCKBACK_FORCE;
            shootingPlayer.velocityY += Math.sin(knockbackAngle) * SHOOT_KNOCKBACK_FORCE;
            shootingPlayer.tankVelocityX += Math.cos(knockbackAngle) * SHOOT_KNOCKBACK_FORCE;
            shootingPlayer.tankVelocityY += Math.sin(knockbackAngle) * SHOOT_KNOCKBACK_FORCE;

            // Broadcast bullet creation
            wss.clients.forEach(client => {
              if (client.readyState === WebSocket.OPEN) {
                client.send(JSON.stringify({
                  type: 'bulletFired',
                  bullet: bullet
                }));
              }
            });
            break;
        }
      } catch (error) {
        console.error('Error parsing message:', error);
      }
    });

    ws.on('close', () => {
      console.log(`Player disconnected: ${playerId}`);

      // Ensure we remove the correct player
      if (gameState.players[playerId]) {
        delete gameState.players[playerId];

        // Notify remaining players
        wss.clients.forEach(client => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({
              type: 'playerLeft',
              playerId: playerId
            }));
          }
        });
      }
    });
  });

  // Game loop for shape physics and collision detection
  let gameLoopCounter = 0;
  let lastShapeSpawnTimes: Record<string, number> = {}; // Track last spawn time for each shape ID

  setInterval(() => {
    gameLoopCounter++;

    // Respawn shapes that have been destroyed
    if (gameState.shapes.length < MAX_SHAPES) {
      const destroyedShapeIds = new Set<string>(); // Keep track of shapes destroyed in this tick

      // Check if any shapes need to be respawned
      for (let i = 0; i < gameState.shapes.length; i++) {
        const shape = gameState.shapes[i];
        if (shape.health <= 0) {
          destroyedShapeIds.add(shape.id);
        }
      }

      // Remove destroyed shapes
      gameState.shapes = gameState.shapes.filter(shape => !destroyedShapeIds.has(shape.id));

      // Respawn shapes after a delay
      for (const destroyedShapeId of Array.from(destroyedShapeIds)) {
        // We need to know the type of the destroyed shape to spawn the correct one.
        // For now, let's assume createShape() handles the logic of what to spawn.
        const respawnDelay = SHAPE_RESPAWN_DELAY;

        setTimeout(() => {
          // Only spawn if the game still needs more shapes and the shape slot is not filled
          if (gameState.shapes.length < MAX_SHAPES) {
            const newShape = createShape();
            gameState.shapes.push(newShape);

            // Broadcast the new shape spawn
            wss.clients.forEach(client => {
              if (client.readyState === WebSocket.OPEN) {
                client.send(JSON.stringify({
                  type: 'shapeSpawned',
                  shape: newShape
                }));
              }
            });
          }
        }, respawnDelay);
      }
    }


    // Only cleanup players who have been inactive for a very long time
    // Don't cleanup dead players as they should respawn
    const inactivePlayerIds = [];
    const MAX_INACTIVITY_TIME = 300000; // 5 minutes instead of 1 minute
    for (const playerId in gameState.players) {
      const player = gameState.players[playerId];
      // Only remove players who have been truly inactive (not just dead)
      // This condition is now simplified as player.health is removed.
      // A more appropriate condition might be based on lastSeen or connection status.
      // For now, we'll rely on 'close' event handling.
    }

    // Update bullet physics
    const bulletsToRemove: string[] = [];

    gameState.bullets.forEach(bullet => {
      // Skip if bullet is already marked for removal to prevent multi-hit
      if (bulletsToRemove.includes(bullet.id)) return;
      // Move bullet
      bullet.x += bullet.vx;
      bullet.y += bullet.vy;
      bullet.distanceTraveled += BULLET_SPEED;

      // Check if bullet is out of range or bounds
      if (bullet.distanceTraveled >= bullet.range ||
          bullet.x < 0 || bullet.x > gameState.gameWidth ||
          bullet.y < 0 || bullet.y > gameState.gameHeight) {
        bulletsToRemove.push(bullet.id);
        return;
      }

      // Check wall collision
      let wallHit = false;
      for (const wall of gameState.walls) {
        if (bullet.x >= wall.x && bullet.x <= wall.x + wall.width &&
            bullet.y >= wall.y && bullet.y <= wall.y + wall.height) {
          wallHit = true;
          break;
        }
      }

      if (wallHit) {
        bulletsToRemove.push(bullet.id);
        return;
      }

      // Check shape collision
      gameState.shapes.forEach(shape => {
        const dx = bullet.x - shape.x;
        const dy = bullet.y - shape.y;
        const distance = Math.sqrt(dx * dx + dy * dy);

        if (distance <= shape.size / 2 + BULLET_SIZE / 2) {
          // Damage shape
          shape.health -= bullet.damage;

          // Apply knockback
          const knockbackForce = 2;
          const normalizedX = dx / distance;
          const normalizedY = dy / distance;
          shape.knockbackVX += normalizedX * knockbackForce;
          shape.knockbackVY += normalizedY * knockbackForce;

          // Mark bullet for removal
          bulletsToRemove.push(bullet.id);

          // Check if shape is destroyed
          if (shape.health <= 0) {
            // Award points to shooter
            if (gameState.players[bullet.playerId]) {
              gameState.players[bullet.playerId].score += shape.exp;
              gameState.players[bullet.playerId].level = Math.floor(gameState.players[bullet.playerId].score / 1000) + 1;

              // Broadcast score update
              wss.clients.forEach(client => {
                if (client.readyState === WebSocket.OPEN) {
                  client.send(JSON.stringify({
                    type: 'scoreUpdate',
                    playerId: bullet.playerId,
                    score: gameState.players[bullet.playerId].score,
                    level: gameState.players[bullet.playerId].level
                  }));
                }
              });
            }

            // Mark shape for removal
            shape.health = 0;
          }

          // Broadcast shape damage
          wss.clients.forEach(client => {
            if (client.readyState === WebSocket.OPEN) {
              client.send(JSON.stringify({
                type: 'shapeDamaged',
                shapeId: shape.id,
                health: shape.health,
                maxHealth: shape.maxHealth
              }));
            }
          });
        }
      });

      // Check player collision (don't let players shoot themselves, skip if bullet already hit something)
      if (!bulletsToRemove.includes(bullet.id)) {
        Object.values(gameState.players).forEach(targetPlayer => {
          if (targetPlayer.id === bullet.playerId) return; // Skip shooter

          const dx = bullet.x - targetPlayer.x;
          const dy = bullet.y - targetPlayer.y;
          const distance = Math.sqrt(dx * dx + dy * dy);

          if (distance <= playerSize / 2 + BULLET_SIZE / 2) {
            // Player hit - apply damage to shield first, then health
            let damage = bullet.damage;

            if (targetPlayer.shield > 0) {
              const shieldDamage = Math.min(damage, targetPlayer.shield);
              targetPlayer.shield -= shieldDamage;
              damage -= shieldDamage;
            }

            if (damage > 0) {
              targetPlayer.health -= damage;
            }

            // Ensure values don't go below 0
            targetPlayer.health = Math.max(0, targetPlayer.health);
            targetPlayer.shield = Math.max(0, targetPlayer.shield);

            // Mark bullet for removal
            bulletsToRemove.push(bullet.id);

            // Broadcast player damage to all clients
            wss.clients.forEach(client => {
              if (client.readyState === WebSocket.OPEN) {
                client.send(JSON.stringify({
                  type: 'playerDamaged',
                  playerId: targetPlayer.id,
                  damage: bullet.damage,
                  health: targetPlayer.health,
                  shield: targetPlayer.shield
                }));
              }
            });

            // Send damage number to the shooter only
            wss.clients.forEach(client => {
              if (client.readyState === WebSocket.OPEN && (client as any).playerId === bullet.playerId) {
                client.send(JSON.stringify({
                  type: 'damageNumber',
                  x: targetPlayer.x,
                  y: targetPlayer.y,
                  damage: bullet.damage
                }));
              }
            });

            // Check if player was eliminated
            if (targetPlayer.health <= 0) {
              // Award points to shooter for eliminating a player
              if (gameState.players[bullet.playerId]) {
                gameState.players[bullet.playerId].score += 100; // Bonus points for player elimination
                gameState.players[bullet.playerId].level = Math.floor(gameState.players[bullet.playerId].score / 1000) + 1;

                // Broadcast score update
                wss.clients.forEach(client => {
                  if (client.readyState === WebSocket.OPEN) {
                    client.send(JSON.stringify({
                      type: 'scoreUpdate',
                      playerId: bullet.playerId,
                      score: gameState.players[bullet.playerId].score,
                      level: gameState.players[bullet.playerId].level
                    }));
                  }
                });
              }

              // Reset the eliminated player's health/shield for respawn
              targetPlayer.health = targetPlayer.maxHealth;
              targetPlayer.shield = targetPlayer.maxShield;

              // Move player to a safe respawn position
              const respawnPlayer = createPlayer(targetPlayer.id);
              targetPlayer.x = respawnPlayer.x;
              targetPlayer.y = respawnPlayer.y;
              targetPlayer.angle = 0;
              targetPlayer.tankDirection = 0;

              // Broadcast player respawn update to all clients
              wss.clients.forEach(client => {
                if (client.readyState === WebSocket.OPEN) {
                  client.send(JSON.stringify({
                    type: 'playerUpdate',
                    id: targetPlayer.id,
                    x: targetPlayer.x,
                    y: targetPlayer.y,
                    health: targetPlayer.health,
                    shield: targetPlayer.shield,
                    angle: targetPlayer.angle,
                    tankDirection: targetPlayer.tankDirection
                  }));
                }
              });
            }
          }
        });
      }
    });

    // Remove bullets that hit something or are out of range
    gameState.bullets = gameState.bullets.filter(bullet => !bulletsToRemove.includes(bullet.id));

    // Broadcast bullet removals
    if (bulletsToRemove.length > 0) {
      wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify({
            type: 'bulletsDestroyed',
            bulletIds: bulletsToRemove
          }));
        }
      });
    }

    // Broadcast bullet position updates
    if (gameState.bullets.length > 0) {
      wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify({
            type: 'bulletsUpdate',
            bullets: gameState.bullets.map(bullet => ({
              id: bullet.id,
              x: bullet.x,
              y: bullet.y,
              angle: bullet.angle
            }))
          }));
        }
      });
    }

    // Update shape physics (knockback movement)
    gameState.shapes.forEach(shape => {
      if (Math.abs(shape.knockbackVX) > 0.05 || Math.abs(shape.knockbackVY) > 0.05) {
        // Apply knockback movement
        const newX = shape.x + shape.knockbackVX;
        const newY = shape.y + shape.knockbackVY;

        // Boundary collision for shapes
        const shapeRadius = shape.size / 2;
        if (newX - shapeRadius < 0 || newX + shapeRadius > gameState.gameWidth) {
          shape.knockbackVX *= -0.25; // Bounce back with halved velocity
        }
        if (newY - shapeRadius < 0 || newY + shapeRadius > gameState.gameHeight) {
          shape.knockbackVY *= -0.25; // Bounce back with halved velocity
        }

        // Wall collision for shapes
        let wallCollision = false;
        for (const wall of gameState.walls) {
          if (newX + shapeRadius > wall.x &&
              newX - shapeRadius < wall.x + wall.width &&
              newY + shapeRadius > wall.y &&
              newY - shapeRadius < wall.y + wall.height) {
            wallCollision = true;
            break;
          }
        }

        if (wallCollision) {
          // Reverse knockback on wall collision (halved)
          shape.knockbackVX *= -0.15;
          shape.knockbackVY *= -0.15;
        } else {
          // Update position if no collision
          shape.x = Math.max(shapeRadius, Math.min(gameState.gameWidth - shapeRadius, newX));
          shape.y = Math.max(shapeRadius, Math.min(gameState.gameHeight - shapeRadius, newY));
        }

        // Apply friction/decay
        shape.knockbackVX *= 0.96; // Increased decay for faster settling
        shape.knockbackVY *= 0.96;

        // Stop very small velocities to prevent endless tiny movements
        if (Math.abs(shape.knockbackVX) < 0.05) shape.knockbackVX = 0;
        if (Math.abs(shape.knockbackVY) < 0.05) shape.knockbackVY = 0;
      }
    });

    // Broadcast shape position updates for knockback every frame when there's movement
    const shapesWithKnockback = gameState.shapes.filter(shape =>
      Math.abs(shape.knockbackVX) > 0.05 || Math.abs(shape.knockbackVY) > 0.05
    );

    if (shapesWithKnockback.length > 0) {
      wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify({
            type: 'shapesPositionUpdate',
            shapes: shapesWithKnockback.map(shape => ({
              id: shape.id,
              x: shape.x,
              y: shape.y,
              knockbackVX: shape.knockbackVX,
              knockbackVY: shape.knockbackVY
            }))
          }));
        }
      });
    }

    // Broadcast player updates (position and angle)
    for (const playerId in gameState.players) {
      const player = gameState.players[playerId];

      // Broadcast player position and angle update
      wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify({
            type: 'playerUpdate',
            id: player.id,
            x: player.x,
            y: player.y,
            angle: player.angle
          }));
        }
      });
    }

  }, 1000/60); // 60 FPS server tick rate

  return httpServer;
}