// Game state variables
let socket = null;
let socketInterval = null; // Interval for sending movement updates
let socketIntervalTime = 100; // Time in ms between movement updates
let socketIntervalId = null; // ID for the movement update interval

let gameState = {
    isInLobby: true,
    isConnected: false,
    playerId: null,
    clientId: null, // Will be set when we receive it from server
    players: {},
    shapes: [],
    walls: [],
    bullets: [],
    gameWidth: 4500,
    gameHeight: 4500,
    camera: { x: 0, y: 0 },
    keys: {},
    mouse: { x: 0, y: 0, angle: 0 },
    shapeSpawnTimers: {}, // Track respawn timers for shapes
    fortzCurrency: 1500, // Track earned Fortz currency (starting with some for testing)
    selectedTank: {
        color: 'blue',
        body: 'body_halftrack',
        weapon: 'turret_01_mk1'
    },
    showShop: false
};

// Expose gameState globally for animation system (after declaration)
window.gameState = gameState;

// Canvas and rendering
let canvas, ctx, minimapCanvas, minimapCtx;
let animationId;

// Tank configuration
const TANK_CONFIG = {
    colors: ['blue', 'camo', 'desert', 'purple', 'red'],
    bodies: ['body_halftrack', 'body_tracks'], // Moved halftrack first as requested
    weapons: ['turret_01_mk1', 'turret_01_mk2', 'turret_01_mk3', 'turret_01_mk4', 'turret_02_mk1', 'turret_02_mk2', 'turret_02_mk3', 'turret_02_mk4'],
    prices: {
        colors: { blue: 0, camo: 0, desert: 0, purple: 0, red: 0 }, // Colors are free, price is per item
        bodies: {
            body_halftrack: 100, // First body item
            body_tracks: 200     // Second body item
        },
        weapons: {
            turret_01_mk1: 300, turret_01_mk2: 400, turret_01_mk3: 500, turret_01_mk4: 600,
            turret_02_mk1: 700, turret_02_mk2: 800, turret_02_mk3: 900, turret_02_mk4: 1000
        }
    },
    // Price multipliers per color tier
    colorMultipliers: {
        blue: 1,      // 100-900
        camo: 10,     // 1000-1900 (100*10 to 900*10)
        desert: 30,   // 3000-3900
        purple: 50,   // 5000-5900
        red: 70       // 7000-7900
    }
};

// Shop layout constants - defined at module scope for consistent access
const SHOP_SQUARE_SIZE = 270; // 2x smaller for Netflix-style browsing (was 540)
const SHOP_GRID_SPACING = 20; // Compact spacing for Netflix-style layout
const SHOP_PREVIEW_SIZE = 200; // Adjusted preview size for smaller boxes

// Dynamic tank images
let tankImages = {};
let weaponImages = {};
let imagesLoaded = false;
let loadedImageCount = 0;
let totalImagesToLoad = 0;

// Initialize image loading with proper fallback
function initializeTankImages() {
    // Calculate total images to load
    totalImagesToLoad = TANK_CONFIG.colors.length * (TANK_CONFIG.bodies.length + TANK_CONFIG.weapons.length);

    // Load all tank body and weapon images
    TANK_CONFIG.colors.forEach(color => {
        tankImages[color] = {};
        weaponImages[color] = {};

        TANK_CONFIG.bodies.forEach(body => {
            loadImageWithFallback(`/tanks/${color}/bodies/${body}`, (img, success) => {
                tankImages[color][body] = img;
                checkImagesLoaded(success);
            });
        });

        TANK_CONFIG.weapons.forEach(weapon => {
            loadImageWithFallback(`/tanks/${color}/weapons/${weapon}`, (img, success) => {
                weaponImages[color][weapon] = img;
                checkImagesLoaded(success);
            });
        });
    });
}

function loadImageWithFallback(basePath, callback) {
    const img = new Image();

    img.onload = () => {
        callback(img, true); // Pass success flag
    };

    img.onerror = () => {
        // Try GIF fallback
        const gifImg = new Image();
        gifImg.onload = () => {
            callback(gifImg, true); // Pass success flag
        };
        gifImg.onerror = () => {
            console.warn(`Failed to load both PNG and GIF for: ${basePath}`);
            callback(null, false); // Pass null and failure flag
        };
        gifImg.src = basePath + '.gif';
    };

    img.src = basePath + '.png';
}

function checkImagesLoaded(success = true) {
    if (success) {
        loadedImageCount++;
    }

    // Check if we've attempted to load all images (count successful + failed attempts)
    const totalAttempts = Object.values(tankImages).reduce((count, colorImages) =>
        count + Object.keys(colorImages).length, 0) +
        Object.values(weaponImages).reduce((count, colorImages) =>
        count + Object.keys(colorImages).length, 0);

    if (totalAttempts >= totalImagesToLoad) {
        imagesLoaded = true;
        console.log(`Tank image loading completed: ${loadedImageCount}/${totalImagesToLoad} loaded successfully`);

        // Verify default tank has valid images
        const { tankImg, weaponImg } = getCurrentTankImages();
        if (!tankImg || !weaponImg) {
            console.warn('Default tank images missing, switching to working default');
            findWorkingDefaultTank();
        }
    }
}

function findWorkingDefaultTank() {
    // Try to find a working color/body/weapon combination
    for (const color of TANK_CONFIG.colors) {
        for (const body of TANK_CONFIG.bodies) {
            for (const weapon of TANK_CONFIG.weapons) {
                const tankImg = tankImages[color]?.[body];
                const weaponImg = weaponImages[color]?.[weapon];
                if (tankImg && weaponImg && tankImg.complete && weaponImg.complete) {
                    gameState.selectedTank = { color, body, weapon };
                    console.log(`Switched to working default: ${color}/${body}/${weapon}`);
                    return;
                }
            }
        }
    }
}

// Get current tank images based on player selection
function getCurrentTankImages(playerTank = gameState.selectedTank) {
    const tankImg = tankImages[playerTank.color]?.[playerTank.body];
    const weaponImg = weaponImages[playerTank.color]?.[playerTank.weapon];
    return { tankImg, weaponImg };
}

// Initialize player animations for the AnimationManager
function initializePlayerAnimations(playerId) {
    if (window.tankAnimationManager) {
        window.tankAnimationManager.createTankBodyAnimation(playerId, gameState.players[playerId]?.selectedTank || gameState.selectedTank);
        window.tankAnimationManager.createWeaponAnimation(playerId, gameState.players[playerId]?.selectedTank || gameState.selectedTank);
    }
}

// Trigger shooting animation using AnimationManager
function triggerShootingAnimation(playerId) {
    if (window.tankAnimationManager) {
        window.tankAnimationManager.triggerShootingAnimation(playerId);
    }
}

// Update movement animation using AnimationManager
function updateMovementAnimation(playerId, velocity) {
    if (window.tankAnimationManager) {
        window.tankAnimationManager.updateMovementAnimation(playerId, velocity);
    }
}

// Enhanced weapon animation with muzzle flash
function triggerWeaponAnimation(playerTank, playerId = gameState.playerId) {
    const weaponImg = weaponImages[playerTank.color]?.[playerTank.weapon];
    if (weaponImg && weaponImg.src && weaponImg.src.includes('.gif')) {
        // Restart GIF animation
        const newImg = new Image();
        newImg.onload = () => {
            weaponImages[playerTank.color][playerTank.weapon] = newImg;
        };
        newImg.src = weaponImg.src.split('?')[0] + '?t=' + Date.now(); // Force reload with timestamp
    }
}

// Muzzle flash animation system
let muzzleFlashes = {}; // Track muzzle flashes for all players

// Screen shake system for realistic impact
let screenShake = { intensity: 0, duration: 0, startTime: 0 };

// Damage numbers system - only visible to the shooter
let damageNumbers = [];

function triggerScreenShake(intensity, duration) {
    screenShake = {
        intensity: intensity,
        duration: duration,
        startTime: Date.now()
    };
}

function triggerMuzzleFlash(playerId) {
    muzzleFlashes[playerId] = {
        intensity: 1.0,
        timer: 0,
        duration: 150, // Shorter, more realistic flash duration
        startTime: Date.now(),
        flashType: Math.floor(Math.random() * 3) // Random flash variation
    };

    // Add subtle screen shake for own player's shots
    if (playerId === gameState.playerId) {
        triggerScreenShake(1.5, 80); // Reduced shake for new animation
    }
}

// Simple working tank body animation
function triggerTankBodyAnimation(playerTank, playerId = gameState.playerId) {
    const tankImg = tankImages[playerTank.color]?.[playerTank.body];
    if (tankImg && tankImg.src && tankImg.src.includes('.gif')) {
        // Restart GIF animation
        const newImg = new Image();
        newImg.onload = () => {
            tankImages[playerTank.color][playerTank.body] = newImg;
        };
        newImg.src = tankImg.src.split('?')[0]; // Clean URL
    }
}

// Helper function to get current player velocity
function getCurrentPlayerVelocity(playerId) {
    if (playerId === gameState.playerId) {
        return tankVelocity; // Use the existing tankVelocity variable
    }
    // For other players, estimate velocity from position changes
    const player = gameState.players[playerId];
    if (player && player.lastPosition) {
        const dx = player.x - player.lastPosition.x;
        const dy = player.y - player.lastPosition.y;
        return { x: dx * 60, y: dy * 60 }; // Scale to per-second velocity
    }
    return { x: 0, y: 0 };
}

// Initialize images
initializeTankImages();

// Game constants
const TANK_SIZE = 60; // Size for tank collision/positioning - smaller hitbox for tighter collision
const TANK_VISUAL_SIZE = 86; // Size for rendering the tank - slightly larger for better visibility
const GUN_SIZE = 92; // Size for gun rendering - 20% smaller (115 * 0.8)
const CAMERA_SMOOTHING = 1.0; // Instant centering to keep player always in center
const TANK_ROTATION_SPEED = 0.15; // Speed of tank rotation animation
const GUN_ROTATION_SPEED = 0.04; // Speed of gun rotation (slower and smoother)

// Tank physics constants for sliding effect
const TANK_ACCELERATION = 0.4; // How fast the tank accelerates
const TANK_DECELERATION = 0.85; // Friction/deceleration when not moving (0.85 = 15% speed loss per frame)
const TANK_MAX_SPEED = 6; // Maximum movement speed
const TANK_SPRINT_MAX_SPEED = 10.8; // Maximum sprint speed (1.8x normal)

// Sprint system constants
const SPRINT_DURATION = 200; // Maximum sprint stamina (2x longer)
const SPRINT_DRAIN_RATE = 2; // How fast sprint drains per frame
const SPRINT_REGEN_RATE = 1; // How fast sprint regenerates per frame
const SPRINT_SPEED_MULTIPLIER = 2.5; // Increased speed boost when sprinting
const SPRINT_COOLDOWN = 30; // Frames to wait before regenerating after exhaustion

// Sprint state
let sprintStamina = SPRINT_DURATION;
let sprintCooldown = 0;
let isSprinting = false;

// Player health state - dual system (shield + health)
let playerHealth = 100;
let maxPlayerHealth = 100;
let playerShield = 100;
let maxPlayerShield = 100;

// Tank physics state for sliding effect (expose globally for animation system)
let tankVelocity = { x: 0, y: 0 };
window.tankVelocity = tankVelocity;
let lastInputDirection = { x: 0, y: 0 };

// Shooting system
let lastShotTime = 0;
const SHOT_COOLDOWN = 500; // 500ms = 2 shots per second
let gunRecoilAnimation = { left: 0, shake: 0 }; // Single gun recoil with shake
let otherPlayerGunRecoils = {}; // Track gun recoil for other players

// Enhanced player recoil system with smooth sliding
let playerRecoil = { vx: 0, vy: 0, active: false, duration: 0 };

// Auto-fire system for Q key
let autoFireEnabled = false;

// Socket.IO connection
function connectToServer() {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws`;

    socket = new WebSocket(wsUrl);

    socket.onopen = () => {
        console.log('Connected to game server');
        gameState.isConnected = true;
        // Start sending movement updates once connected
        startMovementUpdates();
    };

    socket.onmessage = (event) => {
        try {
            const data = JSON.parse(event.data);
            handleServerMessage(data);
        } catch (error) {
            console.error('Error parsing server message:', error);
        }
    };

    socket.onclose = () => {
        console.log('Disconnected from game server');
        gameState.isConnected = false;
        stopMovementUpdates(); // Stop sending updates on disconnect

        // Only attempt to reconnect if we're still in game (not if user left)
        if (!gameState.isInLobby) {
            setTimeout(connectToServer, 3000);
        }
    };

    socket.onerror = (error) => {
        console.error('WebSocket error:', error);
    };
}

// Handle messages from server
function handleServerMessage(data) {
    switch (data.type) {
        case 'gameState':
            gameState.players = data.players || {};
            gameState.shapes = data.shapes || [];
            gameState.walls = data.walls || [];
            gameState.bullets = data.bullets || [];
            gameState.gameWidth = data.gameWidth || 4500;
            gameState.gameHeight = data.gameHeight || 4500;

            // Set playerId if provided
            if (data.playerId) {
                gameState.playerId = data.playerId;
            }
            if (data.clientId) {
                gameState.clientId = data.clientId; // Set the clientId from server
            }

            // Initialize animations for all players
            Object.keys(gameState.players).forEach(playerId => {
                initializePlayerAnimations(playerId);
            });

            updateUI();
            break;

        case 'playerJoined':
            gameState.players[data.player.id] = data.player;
            updatePlayerCount();
            break;

        case 'playerLeft':
            delete gameState.players[data.playerId];
            updatePlayerCount();
            break;

        case 'playersCleanup':
            // Handle bulk player removal
            if (data.removedPlayers) {
                data.removedPlayers.forEach(playerId => {
                    delete gameState.players[playerId];
                });
                updatePlayerCount();
            }
            break;

        case 'playerUpdate':
            // Always create or update player data to ensure visibility
            if (!gameState.players[data.id]) {
                gameState.players[data.id] = {
                    id: data.id,
                    x: data.x || 0,
                    y: data.y || 0,
                    angle: data.angle || 0,
                    tankDirection: data.tankDirection || 0,
                    name: data.name || '',
                    score: data.score || 0,
                    level: data.level || 1,
                    selectedTank: data.selectedTank // Include selectedTank from server
                };

                // Initialize animations for new player
                initializePlayerAnimations(data.id);
            }

            // Update player data only if the values are actually provided
            const player = gameState.players[data.id];
            if (typeof data.x === 'number') player.x = data.x;
            if (typeof data.y === 'number') player.y = data.y;
            if (typeof data.angle === 'number') player.angle = data.angle;
            if (typeof data.tankDirection === 'number') player.tankDirection = data.tankDirection;

            // Update other properties if they exist in the data
            if (data.name !== undefined) player.name = data.name;
            if (data.score !== undefined) player.score = data.score;
            if (data.level !== undefined) player.level = data.level;
            if (data.health !== undefined) player.health = data.health;
            if (data.maxHealth !== undefined) player.maxHealth = data.maxHealth;
            if (data.shield !== undefined) player.shield = data.shield;
            if (data.maxShield !== undefined) player.maxShield = data.maxShield;
            if (data.selectedTank !== undefined) { // Update selectedTank if provided
                player.selectedTank = data.selectedTank;
                initializePlayerAnimations(data.id); // Re-initialize animations if tank changed
            }

            break;

        case 'shapeDestroyed':
            gameState.shapes = gameState.shapes.filter(s => s.id !== data.shapeId);
            // Clear the respawn timer if the shape was destroyed
            delete gameState.shapeSpawnTimers[data.shapeId];
            break;

        case 'shapeSpawned':
            gameState.shapes.push(data.shape);
            // Set respawn timer for the new shape
            if (data.shape.respawnTime) {
                gameState.shapeSpawnTimers[data.shape.id] = data.shape.respawnTime;
            }
            break;

        case 'shapeDamaged':
            const shape = gameState.shapes.find(s => s.id === data.shapeId);
            if (shape) {
                shape.health = data.health;
            }
            break;

        case 'shapesPositionUpdate':
            // Update shape positions for knockback animations with smooth interpolation
            if (data.shapes) {
                data.shapes.forEach(updatedShape => {
                    const shape = gameState.shapes.find(s => s.id === updatedShape.id);
                    if (shape) {
                        // Store previous position for smooth interpolation
                        if (!shape.prevX) shape.prevX = shape.x;
                        if (!shape.prevY) shape.prevY = shape.y;

                        shape.prevX = shape.x;
                        shape.prevY = shape.y;
                        shape.targetX = updatedShape.x;
                        shape.targetY = updatedShape.y;
                        shape.knockbackVX = updatedShape.knockbackVX || 0;
                        shape.knockbackVY = updatedShape.knockbackVY || 0;
                        shape.lastUpdate = Date.now();

                        // Immediate update for now, smooth interpolation handled in render
                        shape.x = updatedShape.x;
                        shape.y = updatedShape.y;
                    }
                });
            }
            break;

        case 'bulletFired':
            gameState.bullets.push(data.bullet);

            // Add gun recoil animation for other players when they shoot
            if (data.bullet.playerId && data.bullet.playerId !== gameState.playerId) {
                if (!otherPlayerGunRecoils[data.bullet.playerId]) {
                    otherPlayerGunRecoils[data.bullet.playerId] = { left: 0, shake: 0 };
                }
                // Trigger realistic recoil for the shooting player
                otherPlayerGunRecoils[data.bullet.playerId].left = 8;
                otherPlayerGunRecoils[data.bullet.playerId].shake = 2;

                // Trigger weapon shooting animation for other players
                const shootingPlayer = gameState.players[data.bullet.playerId];
                if (shootingPlayer && shootingPlayer.selectedTank) {
                    triggerWeaponAnimation(shootingPlayer.selectedTank, data.bullet.playerId);
                    triggerTankBodyAnimation(shootingPlayer.selectedTank, data.bullet.playerId);
                    triggerMuzzleFlash(data.bullet.playerId);
                } else {
                    // Fallback if shooting player's tank data is missing
                    triggerWeaponAnimation(gameState.selectedTank, data.bullet.playerId);
                    triggerTankBodyAnimation(gameState.selectedTank, data.bullet.playerId);
                    triggerMuzzleFlash(data.bullet.playerId);
                }
            }
            break;

        case 'bulletsUpdate':
            if (data.bullets) {
                data.bullets.forEach(updatedBullet => {
                    const bullet = gameState.bullets.find(b => b.id === updatedBullet.id);
                    if (bullet) {
                        bullet.x = updatedBullet.x;
                        bullet.y = updatedBullet.y;
                        bullet.angle = updatedBullet.angle;
                    }
                });
            }
            break;

        case 'bulletsDestroyed':
            if (data.bulletIds) {
                gameState.bullets = gameState.bullets.filter(b => !data.bulletIds.includes(b.id));
            }
            break;

        case 'scoreUpdate':
            if (data.playerId && gameState.players[data.playerId]) {
                gameState.players[data.playerId].score = data.score;
                gameState.players[data.playerId].level = data.level;

                // Update UI if it's our player
                if (data.playerId === gameState.playerId) {
                    updatePlayerStats({ score: data.score, level: data.level });
                }
            }
            break;

        case 'playerDamaged':
            if (data.playerId === gameState.playerId) {
                // Trust server values for health and shield
                playerHealth = data.health || 0;
                playerShield = data.shield || 0;

                updateHealthDisplay();

                // Return to lobby when health reaches 0
                if (playerHealth <= 0) {
                    console.log('Player eliminated - returning to lobby...');
                    // Return to lobby immediately
                    returnToLobby();
                }
            }
            break;

        case 'damageNumber':
            // Only show damage numbers for hits by the current player
            damageNumbers.push({
                x: data.x,
                y: data.y,
                damage: data.damage,
                startTime: Date.now(),
                duration: 1000 // Show for 1 second
            });
            break;
    }
}

// Send message to server
function sendToServer(type, data = {}) {
    if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type, ...data }));
    }
}

function joinGame() {
    // Reset health and shield when joining game
    playerHealth = maxPlayerHealth;
    playerShield = maxPlayerShield;

    // Update health display immediately
    updateHealthDisplay();

    // Close shop if it's open when joining game
    if (gameState.showShop) {
        gameState.showShop = false;
        stopLobbyShopRendering();
    }

    // Start game without name validation
    document.getElementById('lobbyScreen').style.animation = 'fadeOut 0.5s ease-out';
    setTimeout(() => {
        document.getElementById('lobbyScreen').classList.add('hidden');
        document.getElementById('gameCanvas').classList.remove('hidden');
        document.getElementById('ui').classList.remove('hidden');
        document.getElementById('scoreProgressContainer').classList.remove('hidden');
        document.getElementById('centerBottomBoxes').classList.remove('hidden');
        gameState.isInLobby = false;
        initializeGame();
    }, 500);
}

// Game initialization
function initializeGame() {
    canvas = document.getElementById('gameCanvas');
    ctx = canvas.getContext('2d');
    minimapCanvas = document.getElementById('minimapCanvas');
    minimapCtx = minimapCanvas.getContext('2d');

    resizeCanvas();

    // Connect to server
    if (!gameState.isConnected) {
        connectToServer();
    }

    updatePlayerStats();
    updateUI();
    updateHealthDisplay();

    // Setup input handlers
    setupInputHandlers();

    // Start game loop
    gameLoop();

    // Additional UI update after connection is established
    setTimeout(() => {
        updateUI();
    }, 500);
}

function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
}

// Input handling
function setupInputHandlers() {
    // Keyboard input
    document.addEventListener('keydown', (e) => {
        const keyLower = e.key.toLowerCase();
        const keyCode = e.code;

        gameState.keys[keyLower] = true;
        gameState.keys[keyCode] = true;

        // Handle sprint key (Shift or Space)
        if ((e.key === 'Shift' || e.key === ' ') && sprintStamina > 0 && sprintCooldown <= 0) {
            isSprinting = true;
        }

        // Handle Q key for auto-fire
        if (keyLower === 'q' && !gameState.isInLobby) {
            autoFireEnabled = true;
        }

        // Shop toggle is only available in lobby via the UI button
        // No keyboard shortcut during gameplay
    });

    document.addEventListener('keyup', (e) => {
        const keyLower = e.key.toLowerCase();
        const keyCode = e.code;

        gameState.keys[keyLower] = false;
        gameState.keys[keyCode] = false;

        // Handle sprint key release
        if (e.key === 'Shift' || e.key === ' ') {
            isSprinting = false;
        }

        // Handle Q key release to stop auto-fire
        if (keyLower === 'q') {
            autoFireEnabled = false;
        }
    });

    // Mouse input
    canvas.addEventListener('mousemove', (e) => {
        const rect = canvas.getBoundingClientRect();
        gameState.mouse.x = e.clientX - rect.left;
        gameState.mouse.y = e.clientY - rect.top;

        const player = gameState.players[gameState.playerId];
        if (player) {
            const worldMouseX = gameState.mouse.x + gameState.camera.x;
            const worldMouseY = gameState.mouse.y + gameState.camera.y;
            const newAngle = Math.atan2(worldMouseY - player.y, worldMouseX - player.x);
            gameState.mouse.angle = newAngle;
        }
    });

    // Mouse click handling
    canvas.addEventListener('mousedown', (e) => {
        if (e.button === 0) { // Left click
            // Handle shop clicks if shop is open and we're in lobby
            if (gameState.showShop && gameState.isInLobby) {
                handleShopClick(e);
                return;
            }

            // Handle shooting if not in shop
            const currentTime = Date.now();
            const player = gameState.players[gameState.playerId];

            // Check shooting cooldown (2 shots per second)
            if (player && gameState.isConnected && (currentTime - lastShotTime) >= SHOT_COOLDOWN) {
                // Use smoothGunAngle if available for perfect bullet-weapon alignment
                let shootAngle = gameState.mouse.angle; // Default to mouse angle
                if (player.smoothGunAngle !== undefined) {
                    shootAngle = player.smoothGunAngle;
                }

                sendToServer('playerShoot', {
                    angle: shootAngle // Send smooth gun angle for perfect alignment
                });

                // Update last shot time
                lastShotTime = currentTime;

                // Trigger realistic gun recoil animation
                gunRecoilAnimation.left = 8; // Much smaller recoil distance
                gunRecoilAnimation.shake = 2; // Much smaller barrel shake effect

                // Enhanced player recoil (push back) animation with smooth sliding
                const recoilForce = 4; // Further reduced strength of player recoil (60% reduction from 10)
                const recoilAngle = shootAngle + Math.PI; // Opposite direction using same angle
                playerRecoil.vx = Math.cos(recoilAngle) * recoilForce;
                playerRecoil.vy = Math.sin(recoilAngle) * recoilForce;
                playerRecoil.active = true;
                playerRecoil.duration = 12; // Frames for smooth sliding animation

                // Trigger weapon and tank body shooting animation with muzzle flash
                triggerWeaponAnimation(gameState.selectedTank, gameState.playerId);
                triggerTankBodyAnimation(gameState.selectedTank, gameState.playerId);
                triggerMuzzleFlash(gameState.playerId);
            }
        }
    });

    // Window resize
    window.addEventListener('resize', resizeCanvas);
}

// Start sending movement updates
function startMovementUpdates() {
    // Clear any existing interval to prevent duplicates
    stopMovementUpdates();
    // Send updates at a fixed interval
    socketIntervalId = setInterval(() => {
        sendMovementUpdates();
    }, socketIntervalTime);
}

// Stop sending movement updates
function stopMovementUpdates() {
    if (socketIntervalId) {
        clearInterval(socketIntervalId);
        socketIntervalId = null;
    }
}

// Send movement updates to the server
function sendMovementUpdates() {
    if (!gameState.isConnected || !gameState.playerId) return;

    // Calculate input direction
    let inputX = 0, inputY = 0;

    const wPressed = gameState.keys['w'] || gameState.keys['ArrowUp'] || gameState.keys['KeyW'];
    const sPressed = gameState.keys['s'] || gameState.keys['ArrowDown'] || gameState.keys['KeyS'];
    const aPressed = gameState.keys['a'] || gameState.keys['ArrowLeft'] || gameState.keys['KeyA'];
    const dPressed = gameState.keys['d'] || gameState.keys['ArrowRight'] || gameState.keys['KeyD'];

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

    // Store last input for physics calculation
    lastInputDirection.x = inputX;
    lastInputDirection.y = inputY;

    // Update tank physics with sliding effect
    updateTankPhysics(inputX, inputY);

    // Update movement animation for current player when moving
    const isMoving = Math.sqrt(tankVelocity.x * tankVelocity.x + tankVelocity.y * tankVelocity.y) > 0.5;
    if (isMoving) {
        // Trigger tank body animation for movement
        triggerTankBodyAnimation(gameState.selectedTank, gameState.playerId);
    }

    // Reset velocity if we detect we're against a wall (client-side prediction)
    const player = gameState.players[gameState.playerId];
    if (player) {
        // Simple client-side wall check to prevent sliding
        const nextX = player.x + tankVelocity.x;
        const nextY = player.y + tankVelocity.y;

        // If we would hit a wall, stop sliding immediately
        if (isNearWall(nextX, nextY)) {
            tankVelocity.x *= 0.1; // Drastically reduce velocity
            tankVelocity.y *= 0.1;
        }
    }

    sendToServer('playerMove', {
        keys: gameState.keys,
        mouseAngle: gameState.mouse.angle,
        isSprinting: isSprinting,
        velocity: tankVelocity // Send current velocity to server
    });
}

// New function to handle tank sliding physics
function updateTankPhysics(inputX, inputY) {
    const maxSpeed = isSprinting ? TANK_SPRINT_MAX_SPEED : TANK_MAX_SPEED;

    // Apply enhanced player recoil with smooth sliding animation
    if (playerRecoil.active) {
        // Apply initial stronger push with smooth curve
        const recoilMultiplier = playerRecoil.duration > 8 ? 3.5 : 2.0; // Stronger initial push
        tankVelocity.x += playerRecoil.vx * TANK_ACCELERATION * recoilMultiplier;
        tankVelocity.y += playerRecoil.vy * TANK_ACCELERATION * recoilMultiplier;

        // Smooth exponential decay for sliding effect
        playerRecoil.vx *= 0.88; // Slower decay for longer slide
        playerRecoil.vy *= 0.88;

        // Decrease duration counter
        if (playerRecoil.duration) {
            playerRecoil.duration--;
        }

        // Stop recoil when very small or duration expired
        if ((Math.abs(playerRecoil.vx) < 0.3 && Math.abs(playerRecoil.vy) < 0.3) || playerRecoil.duration <= 0) {
            playerRecoil.vx = 0;
            playerRecoil.vy = 0;
            playerRecoil.active = false;
            playerRecoil.duration = 0;
        }
    }

    if (inputX !== 0 || inputY !== 0) {
        // Accelerate towards input direction
        const targetVelocityX = inputX * maxSpeed;
        const targetVelocityY = inputY * maxSpeed;

        tankVelocity.x += (targetVelocityX - tankVelocity.x) * TANK_ACCELERATION;
        tankVelocity.y += (targetVelocityY - tankVelocity.y) * TANK_ACCELERATION;
    } else {
        // Apply friction/deceleration when no input
        tankVelocity.x *= TANK_DECELERATION;
        tankVelocity.y *= TANK_DECELERATION;

        // Stop very small movements to prevent endless tiny sliding
        if (Math.abs(tankVelocity.x) < 0.1) tankVelocity.x = 0;
        if (Math.abs(tankVelocity.y) < 0.1) tankVelocity.y = 0;
    }

    // Limit maximum velocity
    const currentSpeed = Math.sqrt(tankVelocity.x * tankVelocity.x + tankVelocity.y * tankVelocity.y);
    if (currentSpeed > maxSpeed) {
        tankVelocity.x = (tankVelocity.x / currentSpeed) * maxSpeed;
        tankVelocity.y = (tankVelocity.y / currentSpeed) * maxSpeed;
    }
}

// Helper function to check if a position is near a wall
function isNearWall(x, y) {
    const WALL_THRESHOLD = TANK_SIZE / 2; // Distance from wall to trigger collision response

    for (const wall of gameState.walls) {
        const wallLeft = wall.x;
        const wallRight = wall.x + wall.width;
        const wallTop = wall.y;
        const wallBottom = wall.y + wall.height;

        // Check if the tank's bounding box is close to the wall's bounding box
        if (x + WALL_THRESHOLD > wallLeft &&
            x - WALL_THRESHOLD < wallRight &&
            y + WALL_THRESHOLD > wallTop &&
            y - WALL_THRESHOLD < wallBottom) {
            return true;
        }
    }
    return false;
}

function updateCamera(player) {
    // Only update camera for our own player
    if (!player || player.id !== gameState.playerId) return;

    // Skip camera update if player position is not valid (prevents NaN camera values)
    if (!Number.isFinite(player.x) || !Number.isFinite(player.y)) return;

    const targetX = player.x - canvas.width / 2;
    const targetY = player.y - canvas.height / 2;

    gameState.camera.x += (targetX - gameState.camera.x) * CAMERA_SMOOTHING;
    gameState.camera.y += (targetY - gameState.camera.y) * CAMERA_SMOOTHING;
}

function gameLoop() {
    if (!gameState.isInLobby) {
        update();
        render();
        animationId = requestAnimationFrame(gameLoop);
    }
}

function update() {
    // Update animation manager for all animations
    if (window.tankAnimationManager) {
        window.tankAnimationManager.update();
    }

    // Update sprint system
    updateSprintSystem();

    // Update gun recoil animation
    updateGunRecoil();

    // Auto-fire when Q is held down
    if (autoFireEnabled && !gameState.isInLobby) {
        const currentTime = Date.now();
        const player = gameState.players[gameState.playerId];

        if (player && gameState.isConnected && (currentTime - lastShotTime) >= SHOT_COOLDOWN) {
            // Use smoothGunAngle if available for perfect bullet-weapon alignment
            let shootAngle = gameState.mouse.angle;
            if (player.smoothGunAngle !== undefined) {
                shootAngle = player.smoothGunAngle;
            }

            sendToServer('playerShoot', {
                angle: shootAngle
            });

            // Update last shot time
            lastShotTime = currentTime;

            // Trigger realistic gun recoil animation
            gunRecoilAnimation.left = 8;
            gunRecoilAnimation.shake = 2;

            // Enhanced player recoil (push back) animation with smooth sliding
            const recoilForce = 4;
            const recoilAngle = shootAngle + Math.PI;
            playerRecoil.vx = Math.cos(recoilAngle) * recoilForce;
            playerRecoil.vy = Math.sin(recoilAngle) * recoilForce;
            playerRecoil.active = true;
            playerRecoil.duration = 12;

            // Trigger weapon and tank body shooting animation with muzzle flash
            triggerWeaponAnimation(gameState.selectedTank, gameState.playerId);
            triggerTankBodyAnimation(gameState.selectedTank, gameState.playerId);
            triggerMuzzleFlash(gameState.playerId);
        }
    }

    // Handle shape respawn timers
    for (const shapeId in gameState.shapeSpawnTimers) {
        gameState.shapeSpawnTimers[shapeId] -= 0.016; // Decrease timer (assuming 60 FPS)
        if (gameState.shapeSpawnTimers[shapeId] <= 0) {
            // Send request to server to spawn a new shape
            sendToServer('requestShapeSpawn', { type: 'PENTAGON', color: '#1E90FF' }); // Dark Blue Pentagon
            delete gameState.shapeSpawnTimers[shapeId]; // Remove the timer after requesting spawn
        }
    }

    // Only update movement for the current player
    if (!gameState.playerId || !gameState.players[gameState.playerId]) return;

    const player = gameState.players[gameState.playerId];
    if (!player) return;

    // Smooth tank rotation animation for all players
    Object.values(gameState.players).forEach(p => {
        if (p.tankDirection !== undefined && p.currentRotation === undefined) {
            p.currentRotation = p.tankDirection * Math.PI / 4; // 8 directions (45 degrees each)
        }

        if (p.tankDirection !== undefined) {
            const targetRotation = p.tankDirection * Math.PI / 4; // 8 directions (45 degrees each)
            if (p.currentRotation !== undefined) {
                // Calculate shortest rotation path
                let diff = targetRotation - p.currentRotation;

                // Normalize to [-PI, PI]
                while (diff > Math.PI) diff -= 2 * Math.PI;
                while (diff < -Math.PI) diff += 2 * Math.PI;

                // Smooth interpolation
                p.currentRotation += diff * TANK_ROTATION_SPEED;

                // Normalize current rotation
                while (p.currentRotation > 2 * Math.PI) p.currentRotation -= 2 * Math.PI;
                while (p.currentRotation < 0) p.currentRotation += 2 * Math.PI;
            }
        }

        // Initialize smooth gun rotation if not exists
        if (p.smoothGunAngle === undefined) {
            p.smoothGunAngle = p.angle || 0;
        }

        // Smooth gun rotation for all players
        if (p.angle !== undefined) {
            let gunDiff = p.angle - p.smoothGunAngle;

            // Normalize to [-PI, PI]
            while (gunDiff > Math.PI) gunDiff -= 2 * Math.PI;
            while (gunDiff < -Math.PI) gunDiff += 2 * Math.PI;

            // Smooth gun interpolation
            p.smoothGunAngle += gunDiff * GUN_ROTATION_SPEED;

            // Normalize gun angle
            while (p.smoothGunAngle > 2 * Math.PI) p.smoothGunAngle -= 2 * Math.PI;
            while (p.smoothGunAngle < 0) p.smoothGunAngle += 2 * Math.PI;
        }
    });

    // Update camera for our player only
    updateCamera(player);
}

// Sprint system update function
function updateSprintSystem() {
    // Handle sprint cooldown
    if (sprintCooldown > 0) {
        sprintCooldown--;
    }

    // Check if any movement keys are pressed
    const isMoving = gameState.keys['w'] || gameState.keys['a'] || gameState.keys['s'] || gameState.keys['d'] ||
                     gameState.keys['ArrowUp'] || gameState.keys['ArrowLeft'] || gameState.keys['ArrowDown'] || gameState.keys['ArrowRight'] ||
                     gameState.keys['KeyW'] || gameState.keys['KeyA'] || gameState.keys['KeyS'] || gameState.keys['KeyD'];

    // Update sprint stamina
    if (isSprinting && isMoving && sprintStamina > 0) {
        // Drain stamina while sprinting
        sprintStamina -= SPRINT_DRAIN_RATE;
        if (sprintStamina <= 0) {
            sprintStamina = 0;
            isSprinting = false;
            sprintCooldown = SPRINT_COOLDOWN; // Start cooldown when exhausted
        }
    } else if (!isSprinting && sprintCooldown <= 0) {
        // Regenerate stamina when not sprinting
        sprintStamina += SPRINT_REGEN_RATE;
        if (sprintStamina > SPRINT_DURATION) {
            sprintStamina = SPRINT_DURATION;
        }
    }

    // Update sprint bar UI
    updateSprintBar();
}

// Update sprint bar display
function updateSprintBar() {
    const sprintBar = document.getElementById('sprintBar');
    const sprintValue = document.getElementById('sprintValue');

    if (sprintBar) {
        const percentage = (sprintStamina / SPRINT_DURATION) * 100;
        sprintBar.style.width = percentage + '%';

        // Change color based on stamina level
        if (percentage > 60) {
            sprintBar.style.background = 'linear-gradient(90deg, #FFD700 0%, #FFA500 50%, #FF8C00 100%)';
        } else if (percentage > 30) {
            sprintBar.style.background = 'linear-gradient(90deg, #FF8C00 0%, #FF6347 50%, #FF4500 100%)';
        } else {
            sprintBar.style.background = 'linear-gradient(90deg, #FF4500 0%, #DC143C 50%, #B22222 100%)';
        }
    }

    if (sprintValue) {
        sprintValue.textContent = Math.ceil(sprintStamina);
    }
}

// Update gun recoil animation and muzzle flashes
function updateGunRecoil() {
    // Smoothly reduce recoil animation for own player with more realistic physics
    if (gunRecoilAnimation.left > 0) {
        gunRecoilAnimation.left *= 0.75; // Faster initial recovery
        if (gunRecoilAnimation.left < 0.3) gunRecoilAnimation.left = 0;
    }

    // Add barrel shake effect for realism
    if (gunRecoilAnimation.shake > 0) {
        gunRecoilAnimation.shake *= 0.8;
        if (gunRecoilAnimation.shake < 0.2) gunRecoilAnimation.shake = 0;
    }

    // Update recoil animation for other players
    Object.keys(otherPlayerGunRecoils).forEach(playerId => {
        const recoil = otherPlayerGunRecoils[playerId];

        if (recoil.left > 0) {
            recoil.left *= 0.75;
            if (recoil.left < 0.3) recoil.left = 0;
        }

        if (recoil.shake > 0) {
            recoil.shake *= 0.8;
            if (recoil.shake < 0.2) recoil.shake = 0;
        }

        // Clean up recoil data if player is no longer in game
        if (!gameState.players[playerId]) {
            delete otherPlayerGunRecoils[playerId];
        }
    });

    // Update muzzle flashes with dynamic intensity curves
    const currentTime = Date.now();
    Object.keys(muzzleFlashes).forEach(playerId => {
        const flash = muzzleFlashes[playerId];
        const elapsed = currentTime - flash.startTime;

        if (elapsed >= flash.duration) {
            delete muzzleFlashes[playerId];
        } else {
            // Advanced intensity curve for realistic flash behavior
            const progress = elapsed / flash.duration;
            if (progress < 0.1) {
                // Initial bright flash
                flash.intensity = 1.0;
            } else if (progress < 0.3) {
                // Quick bright to medium transition
                flash.intensity = 1.0 - ((progress - 0.1) * 2); // Fast fade from 100% to 60%
            } else {
                // Gradual fade to zero
                flash.intensity = 0.6 * (1 - ((progress - 0.3) / 0.7)); // Slow fade from 60% to 0%
            }

            // Add subtle flicker effect
            flash.intensity *= 0.9 + Math.random() * 0.1;
        }

        // Clean up flash data if player is no longer in game
        if (!gameState.players[playerId]) {
            delete muzzleFlashes[playerId];
        }
    });
}

// Update health display - dual system (shield + health)
function updateHealthDisplay() {
    const healthBar = document.getElementById('healthBar');
    const healthValue = document.getElementById('healthValue');
    const shieldBar = document.getElementById('shieldBar');
    const shieldValue = document.getElementById('shieldValue');

    // Update health bar (green)
    if (healthBar) {
        const percentage = (playerHealth / maxPlayerHealth) * 100;
        healthBar.style.width = percentage + '%';
    }

    if (healthValue) {
        healthValue.textContent = Math.ceil(playerHealth);
    }

    // Update shield bar (blue)
    if (shieldBar) {
        const percentage = (playerShield / maxPlayerShield) * 100;
        shieldBar.style.width = percentage + '%';
    }

    if (shieldValue) {
        shieldValue.textContent = Math.ceil(playerShield);
    }
}

function render() {
    // Clear canvas
    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Apply screen shake effect for realistic gun impact
    let shakeX = 0, shakeY = 0;
    if (screenShake.intensity > 0) {
        const elapsed = Date.now() - screenShake.startTime;
        if (elapsed < screenShake.duration) {
            const progress = elapsed / screenShake.duration;
            const currentIntensity = screenShake.intensity * (1 - progress); // Fade out
            shakeX = (Math.random() - 0.5) * currentIntensity * 2;
            shakeY = (Math.random() - 0.5) * currentIntensity * 2;
        } else {
            screenShake.intensity = 0; // Reset shake when done
        }
    }

    // Save context for camera transform with shake
    ctx.save();
    ctx.translate(-gameState.camera.x + shakeX, -gameState.camera.y + shakeY);

    // Draw grid
    drawGrid();

    // Draw arena boundary fence
    drawArenaFence();

    // Draw walls
    drawWalls();

    // Draw shapes
    drawShapes();

    // Draw players (tanks)
    drawPlayers();

    // Draw bullets
    drawBullets();

    // Draw damage numbers
    drawDamageNumbers();

    // Restore context
    ctx.restore();

    // Draw minimap
    drawMinimap();

    // Draw shop if open AND we're in the lobby (never show shop during gameplay)
    if (gameState.showShop && gameState.isInLobby) {
        drawShop();
    }
}

function drawGrid() {
    const hexSize = 40;
    const hexWidth = hexSize * Math.sqrt(3); // Correct horizontal spacing
    const hexHeight = hexSize * 2;
    const vertSpacing = hexHeight * 0.75; // Vertical spacing for perfect fit

    // Only draw hexagons visible in the current viewport
    const viewLeft = gameState.camera.x;
    const viewRight = gameState.camera.x + canvas.width;
    const viewTop = gameState.camera.y;
    const viewBottom = gameState.camera.y + canvas.height;

    ctx.strokeStyle = 'rgba(0, 247, 255, 0.15)';
    ctx.lineWidth = 1.5;

    // Calculate starting points to ensure perfect grid alignment
    const startRow = Math.floor(viewTop / vertSpacing);
    const endRow = Math.ceil(viewBottom / vertSpacing);
    const startCol = Math.floor(viewLeft / hexWidth);
    const endCol = Math.ceil(viewRight / hexWidth);

    // Draw hexagons in perfect grid pattern
    for (let row = startRow; row <= endRow; row++) {
        for (let col = startCol; col <= endCol; col++) {
            const y = row * vertSpacing;
            const offsetX = (row % 2 === 0) ? 0 : hexWidth / 2;
            const x = col * hexWidth + offsetX;

            // Only draw if in bounds
            if (x >= -hexSize && x <= gameState.gameWidth + hexSize &&
                y >= -hexSize && y <= gameState.gameHeight + hexSize) {
                drawHexagonShape(ctx, x, y, hexSize);
            }
        }
    }
}

function drawHexagonShape(ctx, centerX, centerY, size) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i - Math.PI / 6;
        const x = centerX + size * Math.cos(angle);
        const y = centerY + size * Math.sin(angle);
        if (i === 0) {
            ctx.moveTo(x, y);
        } else {
            ctx.lineTo(x, y);
        }
    }
    ctx.closePath();
    ctx.stroke();
}

function drawArenaFence() {
    const WORLD_WIDTH = 4500;
    const WORLD_HEIGHT = 4500;

    ctx.save();

    // Dark green outer fence
    ctx.strokeStyle = 'rgba(0, 100, 0, 0.9)'; // Dark green
    ctx.lineWidth = 8;
    ctx.strokeRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Medium green inner fence
    ctx.strokeStyle = 'rgba(34, 139, 34, 0.8)'; // Forest green
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, WORLD_WIDTH - 8, WORLD_HEIGHT - 8);

    // Light green innermost fence
    ctx.strokeStyle = 'rgba(50, 205, 50, 0.6)'; // Lime green
    ctx.lineWidth = 2;
    ctx.strokeRect(8, 8, WORLD_WIDTH - 16, WORLD_HEIGHT - 16);

    // Corner markers with dark green
    ctx.fillStyle = 'rgba(0, 100, 0, 0.8)';
    const coreSize = 12;
    ctx.fillRect(0, 0, coreSize, coreSize);
    ctx.fillRect(WORLD_WIDTH - coreSize, 0, coreSize, coreSize);
    ctx.fillRect(0, WORLD_HEIGHT - coreSize, coreSize, coreSize);
    ctx.fillRect(WORLD_WIDTH - coreSize, WORLD_HEIGHT - coreSize, coreSize, coreSize);

    ctx.restore();
}

function drawWalls() {
    const time = Date.now() * 0.001;

    gameState.walls.forEach((wall, index) => {
        ctx.save();

        // Calculate wall center and hexagon size
        const centerX = wall.x + wall.width / 2;
        const centerY = wall.y + wall.height / 2;
        const hexagonSize = Math.min(wall.width, wall.height) / 2;

        // Draw shadow hexagon
        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const angle = (Math.PI / 3) * i - Math.PI / 6;
            const x = centerX + 4 + hexagonSize * Math.cos(angle);
            const y = centerY + 4 + hexagonSize * Math.sin(angle);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();

        // Red gradient with animated pulse
        const pulse = Math.sin(time * 1.5 + index * 0.3) * 0.1 + 0.9;
        const wallGradient = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, hexagonSize);
        wallGradient.addColorStop(0, `rgba(255, 100, 100, ${pulse})`);
        wallGradient.addColorStop(0.3, `rgba(220, 50, 50, ${pulse})`);
        wallGradient.addColorStop(0.6, `rgba(180, 20, 20, ${pulse})`);
        wallGradient.addColorStop(1, `rgba(100, 5, 5, ${pulse})`);

        ctx.fillStyle = wallGradient;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const angle = (Math.PI / 3) * i - Math.PI / 6;
            const x = centerX + hexagonSize * Math.cos(angle);
            const y = centerY + hexagonSize * Math.sin(angle);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();

        // Glowing red border
        ctx.strokeStyle = '#ff6666';
        ctx.lineWidth = 3;
        ctx.shadowColor = '#ff0000';
        ctx.shadowBlur = 15 + Math.sin(time * 2 + index) * 5;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const angle = (Math.PI / 3) * i - Math.PI / 6;
            const x = centerX + hexagonSize * Math.cos(angle);
            const y = centerY + hexagonSize * Math.sin(angle);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();

        // Inner red highlight
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#ffaaaa';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const angle = (Math.PI / 3) * i - Math.PI / 6;
            const x = centerX + (hexagonSize - 2) * Math.cos(angle);
            const y = centerY + (hexagonSize - 2) * Math.sin(angle);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();

        // Energy pattern effect
        ctx.strokeStyle = '#ff0000';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const angle = (Math.PI / 3) * i - Math.PI / 6;
            const x = centerX + (hexagonSize - 1) * Math.cos(angle);
            const y = centerY + (hexagonSize - 1) * Math.sin(angle);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.restore();
    });
}

function drawShapes() {
    gameState.shapes.forEach((shape, index) => {
        ctx.save();

        // Add knockback visual effect - slight shake when being knocked back
        let shakeX = 0, shakeY = 0;
        if (shape.knockbackVX || shape.knockbackVY) {
            const intensity = Math.sqrt((shape.knockbackVX || 0) ** 2 + (shape.knockbackVY || 0) ** 2);
            if (intensity > 1) {
                shakeX = (Math.random() - 0.5) * Math.min(intensity * 0.3, 3);
                shakeY = (Math.random() - 0.5) * Math.min(intensity * 0.3, 3);
            }
        }

        ctx.translate(shape.x + shakeX, shape.y + shakeY);

        // Multi-layer shadow for depth
        ctx.save();
        for (let shadowLayer = 0; shadowLayer < 3; shadowLayer++) {
            const shadowOffset = (shadowLayer + 1) * 3;
            const shadowAlpha = 0.5 - shadowLayer * 0.15;

            ctx.fillStyle = `rgba(0, 0, 0, ${shadowAlpha})`;
            ctx.translate(shadowOffset, shadowOffset);
            drawShapeGeometry(ctx, shape.type, shape.size);
            ctx.translate(-shadowOffset, -shadowOffset);
        }
        ctx.restore();

        // Static 3D gradient with fixed light source
        const lightX = -shape.size * 0.3;
        const lightY = -shape.size * 0.3;

        const gradient = ctx.createRadialGradient(
            lightX, lightY, 0,
            0, 0, shape.size / 2
        );

        gradient.addColorStop(0, lightenColor(shape.color, 90));
        gradient.addColorStop(0.2, lightenColor(shape.color, 60));
        gradient.addColorStop(0.4, lightenColor(shape.color, 30));
        gradient.addColorStop(0.7, shape.color);
        gradient.addColorStop(0.9, darkenColor(shape.color, 40));
        gradient.addColorStop(1, darkenColor(shape.color, 70));

        ctx.fillStyle = gradient;

        // Draw shape with 3D effect based on type
        if (shape.type === 'CIRCLE') {
            draw3DCircle(ctx, shape.size, true);
        } else if (shape.type === 'TRIANGLE') {
            draw3DTriangle(ctx, shape.size, true);
        } else if (shape.type === 'STAR') {
            draw3DStar(ctx, shape.size, true);
        } else if (shape.type === 'DIAMOND') {
            draw3DDiamond(ctx, shape.size, true);
        } else if (shape.type === 'PLUS') {
            draw3DPlus(ctx, shape.size, true);
        } else if (shape.type === 'PENTAGON') {
            draw3DPentagon(ctx, shape.size, true);
        }

        // Static border outline
        ctx.shadowBlur = 0;
        ctx.strokeStyle = lightenColor(shape.color, 70);
        ctx.lineWidth = 2;
        drawShapeGeometry(ctx, shape.type, shape.size, true);

        ctx.restore();

        // Enhanced health bar for damaged shapes
        if (shape.health < shape.maxHealth) {
            drawEnhancedHealthBar(shape.x, shape.y - shape.size / 2 - 25, shape.size + 8, shape.health, shape.maxHealth);
        }
    });
}

// Draw all players as tanks
function drawPlayers() {
    if (!imagesLoaded) return; // Wait for images to load

    Object.values(gameState.players).forEach(player => {
        ctx.save();

        // Get tank images for this player (use player's selection or default to current selection)
        const playerTank = player.selectedTank || gameState.selectedTank;
        const { tankImg, weaponImg } = getCurrentTankImages(playerTank);

        // Skip drawing if images aren't loaded yet
        if (!tankImg || !weaponImg || !tankImg.complete || !weaponImg.complete) {
            ctx.restore();
            return;
        }

        // Move to player position
        ctx.translate(player.x, player.y);

        // Use smooth rotation instead of instant snap
        const currentRotation = player.currentRotation || 0;

        // Rotate tank body smoothly
        ctx.rotate(currentRotation);

        // Draw tank body using visual size (slightly larger than collision box for better appearance)
        const tankScale = TANK_VISUAL_SIZE / Math.max(tankImg.width, tankImg.height);
        ctx.drawImage(
            tankImg,
            -tankImg.width * tankScale / 2,
            -tankImg.height * tankScale / 2,
            tankImg.width * tankScale,
            tankImg.height * tankScale
        );

        // Reset rotation for guns
        ctx.rotate(-currentRotation);

        // Draw single centered gun with 360-degree rotation following mouse and recoil animation
        const gunScale = GUN_SIZE / Math.max(weaponImg.width, weaponImg.height);

        // Get recoil values for this player
        let currentRecoil = 0;
        let currentShake = 0;
        if (player.id === gameState.playerId) {
            // Use own player recoil
            currentRecoil = gunRecoilAnimation.left || 0;
            currentShake = gunRecoilAnimation.shake || 0;
        } else if (otherPlayerGunRecoils[player.id]) {
            // Use other player recoil
            currentRecoil = otherPlayerGunRecoils[player.id].left || 0;
            currentShake = otherPlayerGunRecoils[player.id].shake || 0;
        }

        // Single centered gun with realistic recoil animation and muzzle flash
        ctx.save();
        ctx.rotate((player.smoothGunAngle || player.angle || 0) + Math.PI/2); // Point towards mouse cursor direction + 90 degrees with smooth rotation

        // Apply realistic barrel shake (random offset during recoil)
        const shakeX = currentShake > 0 ? (Math.random() - 0.5) * currentShake * 0.5 : 0;
        const shakeY = currentShake > 0 ? (Math.random() - 0.5) * currentShake * 0.3 : 0;

        // Apply recoil backwards along the gun barrel with shake
        ctx.translate(shakeX, currentRecoil + shakeY);

        // Draw muzzle flash if active
        const flash = muzzleFlashes[player.id];
        if (flash && flash.intensity > 0) {
            drawMuzzleFlash(ctx, weaponImg, gunScale, flash.intensity);
        }

        ctx.drawImage(
            weaponImg,
            -weaponImg.width * gunScale / 2,
            -weaponImg.height * gunScale / 2,
            weaponImg.width * gunScale,
            weaponImg.height * gunScale
        );
        ctx.restore();

        ctx.restore();

        // Draw health bar for OTHER players only (not your own player)
        if (player.id !== gameState.playerId && ((player.health ?? 100) < (player.maxHealth ?? 100) || (player.shield ?? 100) < (player.maxShield ?? 100))) {
            drawDualHealthBar(player.x, player.y - TANK_VISUAL_SIZE/2 - 25, TANK_VISUAL_SIZE + 8, player.health ?? 100, player.maxHealth ?? 100, player.shield ?? 100, player.maxShield ?? 100);
        }
    });
}

// Draw shape geometry based on type
function drawShapeGeometry(ctx, type, size, strokeOnly = false) {
    if (type === 'CIRCLE') {
        const radius = size / 2;
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        if (strokeOnly) {
            ctx.stroke();
        } else {
            ctx.fill();
        }
    } else if (type === 'TRIANGLE') {
        const height = size / 2;
        const base = size / 2;
        ctx.beginPath();
        ctx.moveTo(0, -height);
        ctx.lineTo(-base, height);
        ctx.lineTo(base, height);
        ctx.closePath();
        if (strokeOnly) {
            ctx.stroke();
        } else {
            ctx.fill();
        }
    } else if (type === 'STAR') {
        const spikes = 5;
        const outerRadius = size / 2;
        const innerRadius = outerRadius * 0.4;
        ctx.beginPath();
        for (let i = 0; i < spikes * 2; i++) {
            const angle = (i * Math.PI) / spikes;
            const x = Math.cos(angle) * radius;
            const y = Math.sin(angle) * radius;
            if (i === 0) {
                ctx.moveTo(x, y);
            } else {
                ctx.lineTo(x, y);
            }
        }
        ctx.closePath();
        if (strokeOnly) {
            ctx.stroke();
        } else {
            ctx.fill();
        }
    } else if (type === 'DIAMOND') {
        const radius = size / 2;
        ctx.beginPath();
        ctx.moveTo(0, -radius);          // Top
        ctx.lineTo(radius * 0.6, 0);     // Right
        ctx.lineTo(0, radius);           // Bottom
        ctx.lineTo(-radius * 0.6, 0);    // Left
        ctx.closePath();
        if (strokeOnly) {
            ctx.stroke();
        } else {
            ctx.fill();
        }
    } else if (type === 'PLUS') {
        const radius = size / 2;
        const thickness = radius * 0.3;
        ctx.beginPath();
        // Vertical bar
        ctx.rect(-thickness/2, -radius, thickness, size);
        // Horizontal bar
        ctx.rect(-radius, -thickness/2, size, thickness);
        if (strokeOnly) {
            ctx.stroke();
        } else {
            ctx.fill();
        }
    } else if (type === 'PENTAGON') {
        const radius = size / 2;
        const numSides = 5;
        ctx.beginPath();
        for (let i = 0; i < numSides; i++) {
            const angle = (Math.PI * 2 * i) / numSides - Math.PI / 2; // Adjust angle for top point
            const x = Math.cos(angle) * radius;
            const y = Math.sin(angle) * radius;
            if (i === 0) {
                ctx.moveTo(x, y);
            } else {
                ctx.lineTo(x, y);
            }
        }
        ctx.closePath();
        if (strokeOnly) {
            ctx.stroke();
        } else {
            ctx.fill();
        }
    }
}

// Enhanced 3D circle with depth rings
function draw3DCircle(ctx, size, isMainLayer) {
    const radius = size / 2;

    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();

    if (isMainLayer) {
        ctx.stroke();

        // Add concentric rings for depth
        for (let i = 1; i <= 3; i++) {
            const ringRadius = radius * (0.8 - i * 0.15);
            const ringAlpha = 0.6 - i * 0.15;

            ctx.strokeStyle = `rgba(255, 255, 255, ${ringAlpha})`;
            ctx.lineWidth = 1.5 - i * 0.3;
            ctx.beginPath();
            ctx.arc(0, 0, ringRadius, 0, Math.PI * 2);
            ctx.stroke();
        }

        // Central highlight
        ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
        ctx.beginPath();
        ctx.arc(-radius * 0.2, -radius * 0.2, radius * 0.15, 0, Math.PI * 2);
        ctx.fill();
    }
}

// Enhanced 3D triangle with beveled edges
function draw3DTriangle(ctx, size, isMainLayer) {
    const height = size / 2;
    const base = size / 2;

    ctx.beginPath();
    ctx.moveTo(0, -height);
    ctx.lineTo(-base, height);
    ctx.lineTo(base, height);
    ctx.closePath();
    ctx.fill();

    if (isMainLayer) {
        ctx.stroke();

        // Add beveled edges
        const bevelSize = size * 0.15;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
        ctx.lineWidth = 1.5;

        // Inner triangle
        ctx.beginPath();
        ctx.moveTo(0, -height * 0.6);
        ctx.lineTo(-base * 0.6, height * 0.3);
        ctx.lineTo(base * 0.6, height * 0.3);
        ctx.closePath();
        ctx.stroke();

        // Highlight edges
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-base * 0.2, -height * 0.3);
        ctx.lineTo(-base * 0.6, height * 0.3);
        ctx.stroke();

        // Central bright spot
        ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.beginPath();
        ctx.arc(-size * 0.1, -size * 0.1, size * 0.08, 0, Math.PI * 2);
        ctx.fill();
    }
}

// Static 3D star with dimensional spikes
function draw3DStar(ctx, size, isMainLayer) {
    const spikes = 5;
    const outerRadius = size / 2;
    const innerRadius = outerRadius * 0.4;

    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
        const angle = (i * Math.PI) / spikes;
        const radius = i % 2 === 0 ? outerRadius : innerRadius;
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius;

        if (i === 0) {
            ctx.moveTo(x, y);
        } else {
            ctx.lineTo(x, y);
        }
    }
    ctx.closePath();
    ctx.fill();

    if (isMainLayer) {
        ctx.stroke();

        // Add static dimensional spike highlights
        for (let i = 0; i < spikes; i++) {
            const angle = (i * 2 * Math.PI) / spikes;
            const tipX = Math.cos(angle) * outerRadius * 0.8;
            const tipY = Math.sin(angle) * outerRadius * 0.8;

            // Static spike highlight
            const highlightGradient = ctx.createRadialGradient(
                tipX, tipY, 0,
                tipX, tipY, outerRadius * 0.3
            );
            highlightGradient.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
            highlightGradient.addColorStop(1, 'rgba(255, 255, 255, 0)');

            ctx.fillStyle = highlightGradient;
            ctx.beginPath();
            ctx.arc(tipX, tipY, outerRadius * 0.2, 0, Math.PI * 2);
            ctx.fill();
        }

        // Static bright core
        ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.beginPath();
        ctx.arc(0, 0, innerRadius * 0.6, 0, Math.PI * 2);
        ctx.fill();

        // Static energy rings for depth
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.lineWidth = 2;
        for (let ring = 0; ring < 2; ring++) {
            const ringRadius = innerRadius * (0.8 + ring * 0.3);

            ctx.beginPath();
            ctx.arc(0, 0, ringRadius, 0, Math.PI * 2);
            ctx.stroke();
        }
    }
}

// Static 3D diamond with crystalline facets
function draw3DDiamond(ctx, size, isMainLayer) {
    const radius = size / 2;

    ctx.beginPath();
    ctx.moveTo(0, -radius);          // Top
    ctx.lineTo(radius * 0.7, 0);     // Right
    ctx.lineTo(0, radius);           // Bottom
    ctx.lineTo(-radius * 0.7, 0);    // Left
    ctx.closePath();
    ctx.fill();

    if (isMainLayer) {
        ctx.stroke();

        // Create static crystalline facet effect
        const facets = [
            // Top facets (brightest)
            { points: [[0, -radius], [radius * 0.35, -radius * 0.5], [0, 0]], alpha: 0.8 },
            { points: [[0, -radius], [-radius * 0.35, -radius * 0.5], [0, 0]], alpha: 0.6 },
            // Right facets
            { points: [[radius * 0.7, 0], [radius * 0.35, -radius * 0.5], [0, 0]], alpha: 0.5 },
            { points: [[radius * 0.7, 0], [radius * 0.35, radius * 0.5], [0, 0]], alpha: 0.3 },
            // Bottom facets (darkest)
            { points: [[0, radius], [radius * 0.35, radius * 0.5], [0, 0]], alpha: 0.2 },
            { points: [[0, radius], [-radius * 0.35, radius * 0.5], [0, 0]], alpha: 0.1 },
            // Left facets
            { points: [[-radius * 0.7, 0], [-radius * 0.35, -radius * 0.5], [0, 0]], alpha: 0.7 },
            { points: [[-radius * 0.7, 0], [-radius * 0.35, radius * 0.5], [0, 0]], alpha: 0.3 }
        ];

        facets.forEach((facet) => {
            ctx.fillStyle = `rgba(255, 255, 255, ${facet.alpha})`;

            ctx.beginPath();
            ctx.moveTo(facet.points[0][0], facet.points[0][1]);
            ctx.lineTo(facet.points[1][0], facet.points[1][1]);
            ctx.lineTo(facet.points[2][0], facet.points[2][1]);
            ctx.closePath();
            ctx.fill();
        });

        // Static brilliant center sparkle
        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.beginPath();
        ctx.arc(0, 0, radius * 0.15, 0, Math.PI * 2);
        ctx.fill();

        // Static sparkle rays in cross pattern
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.lineWidth = 2;
        for (let i = 0; i < 4; i++) {
            const rayAngle = (i * Math.PI) / 2;
            const rayLength = radius * 0.4;

            ctx.save();
            ctx.rotate(rayAngle);
            ctx.beginPath();
            ctx.moveTo(0, -radius * 0.1);
            ctx.lineTo(0, -rayLength);
            ctx.stroke();
            ctx.restore();
        }

        // Static prismatic edge highlights
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-radius * 0.2, -radius * 0.7);
        ctx.lineTo(radius * 0.2, -radius * 0.3);
        ctx.stroke();

        // Additional edge highlight on the right
        ctx.beginPath();
        ctx.moveTo(radius * 0.5, -radius * 0.2);
        ctx.lineTo(radius * 0.3, radius * 0.3);
        ctx.stroke();
    }
}

// Simple green plus shape for health items
function draw3DPlus(ctx, size, isMainLayer) {
    const radius = size / 2;
    const thickness = radius * 0.3;

    // Draw the plus shape base
    ctx.beginPath();
    // Vertical bar
    ctx.rect(-thickness/2, -radius, thickness, size);
    // Horizontal bar
    ctx.rect(-radius, -thickness/2, size, thickness);
    ctx.fill();

    if (isMainLayer) {
        // Simple white border
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.lineWidth = 1;
        ctx.stroke();
    }
}

// New function for drawing a 3D Pentagon
function draw3DPentagon(ctx, size, isMainLayer) {
    const radius = size / 2;
    const numSides = 5;

    ctx.beginPath();
    for (let i = 0; i < numSides; i++) {
        const angle = (Math.PI * 2 * i) / numSides - Math.PI / 2; // Adjust angle for top point
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius;
        if (i === 0) {
            ctx.moveTo(x, y);
        } else {
            ctx.lineTo(x, y);
        }
    }
    ctx.fill();

    if (isMainLayer) {
        ctx.stroke();

        // Add a subtle glow effect
        ctx.shadowColor = 'rgba(255, 255, 255, 0.6)';
        ctx.shadowBlur = 10;

        // Add some internal shading for a 3D feel
        const shadeColor = 'rgba(255, 255, 255, 0.3)';
        const shadeSize = radius * 0.3;
        const shadeX = radius * 0.3;
        const shadeY = radius * 0.2;

        // Side shading
        ctx.save();
        ctx.fillStyle = shadeColor;
        ctx.beginPath();
        ctx.moveTo(0, -radius);
        ctx.lineTo(shadeX, -radius * 0.5);
        ctx.lineTo(shadeX, -radius * 0.5 + shadeSize);
        ctx.lineTo(0, -radius + shadeSize);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Bottom shading
        ctx.save();
        ctx.fillStyle = shadeColor;
        ctx.beginPath();
        ctx.moveTo(radius * 0.6, radius * 0.8);
        ctx.lineTo(radius * 0.3, radius);
        ctx.lineTo(radius * 0.3 + shadeSize, radius * 0.9);
        ctx.lineTo(radius * 0.6 + shadeSize, radius * 0.7);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Central highlight
        ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.beginPath();
        ctx.arc(0, 0, radius * 0.2, 0, Math.PI * 2);
        ctx.fill();
    }
}

function drawStar(ctx, x, y, radius) {
    const spikes = 5;
    const outerRadius = radius;
    const innerRadius = radius * 0.5;

    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
        const angle = (i * Math.PI) / spikes;
        const r = i % 2 === 0 ? outerRadius : innerRadius;
        const px = x + Math.cos(angle) * r;
        const py = y + Math.sin(angle) * r;

        if (i === 0) {
            ctx.moveTo(px, py);
        } else {
            ctx.lineTo(px, py);
        }
    }
    ctx.closePath();
}

function drawDiamond(ctx, x, y, size) {
    ctx.beginPath();
    ctx.moveTo(x, y - size);      // Top point
    ctx.lineTo(x + size * 0.7, y); // Right point
    ctx.lineTo(x, y + size);      // Bottom point
    ctx.lineTo(x - size * 0.7, y); // Left point
    ctx.closePath();
}

function drawEnhancedHealthBar(x, y, width, health, maxHealth) {
    const barWidth = width;
    const barHeight = 6;
    const healthPercent = health / maxHealth;

    ctx.save();

    // Background shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(x - barWidth/2, y, barWidth, barHeight);

    // Background
    ctx.fillStyle = 'rgba(120, 0, 0, 0.8)';
    ctx.fillRect(x - barWidth/2, y + 1, barWidth, barHeight - 2);

    // Health gradient
    const healthGradient = ctx.createLinearGradient(x - barWidth/2, 0, x + barWidth/2, 0);
    if (healthPercent > 0.6) {
        healthGradient.addColorStop(0, '#4CAF50');
        healthGradient.addColorStop(1, '#66BB6A');
    } else if (healthPercent > 0.3) {
        healthGradient.addColorStop(0, '#FF9800');
        healthGradient.addColorStop(1, '#FFB74D');
    } else {
        healthGradient.addColorStop(0, '#F44336');
        healthGradient.addColorStop(1, '#EF5350');
    }

    ctx.fillStyle = healthGradient;
    ctx.fillRect(x - barWidth/2, y + 1, barWidth * healthPercent, barHeight - 2);

    // Border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - barWidth/2, y, barWidth, barHeight);

    ctx.restore();
}

// New dual health bar function (blue shield + green health)
function drawDualHealthBar(x, y, width, health, maxHealth, shield, maxShield) {
    const barWidth = width;
    const barHeight = 8;
    const shieldPercent = shield / maxShield;
    const healthPercent = health / maxHealth;

    ctx.save();

    // Background shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(x - barWidth/2, y, barWidth, barHeight);

    // Background
    ctx.fillStyle = 'rgba(60, 60, 60, 0.8)';
    ctx.fillRect(x - barWidth/2, y + 1, barWidth, barHeight - 2);

    // Shield bar (blue) - top half
    if (shield > 0) {
        const shieldGradient = ctx.createLinearGradient(x - barWidth/2, 0, x + barWidth/2, 0);
        shieldGradient.addColorStop(0, '#2196F3');  // Blue
        shieldGradient.addColorStop(1, '#42A5F5');  // Lighter blue

        ctx.fillStyle = shieldGradient;
        ctx.fillRect(x - barWidth/2, y + 1, barWidth * shieldPercent, (barHeight - 2) / 2);
    }

    // Health bar (green) - bottom half
    if (health > 0) {
        const healthGradient = ctx.createLinearGradient(x - barWidth/2, 0, x + barWidth/2, 0);
        healthGradient.addColorStop(0, '#4CAF50');  // Green
        healthGradient.addColorStop(1, '#66BB6A');  // Lighter green

        ctx.fillStyle = healthGradient;
        ctx.fillRect(x - barWidth/2, y + 1 + (barHeight - 2) / 2, barWidth * healthPercent, (barHeight - 2) / 2);
    }

    // Border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - barWidth/2, y, barWidth, barHeight);

    // Divider line between shield and health
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(x - barWidth/2, y + barHeight/2);
    ctx.lineTo(x + barWidth/2, y + barHeight/2);
    ctx.stroke();

    ctx.restore();
}

function drawMinimap() {
    const scale = 150 / Math.max(gameState.gameWidth, gameState.gameHeight);

    // Clear minimap
    minimapCtx.fillStyle = '#1a1a2e';
    minimapCtx.fillRect(0, 0, 150, 150);

    // Draw walls
    minimapCtx.fillStyle = '#555';
    gameState.walls.forEach(wall => {
        minimapCtx.fillRect(
            wall.x * scale,
            wall.y * scale,
            wall.width * scale,
            wall.height * scale
        );
    });

    // Draw player location with direction arrow
    if (gameState.playerId && gameState.players[gameState.playerId]) {
        const player = gameState.players[gameState.playerId];
        const playerX = player.x * scale;
        const playerY = player.y * scale;
        const angle = player.angle + Math.PI / 2;

        minimapCtx.save();
        minimapCtx.translate(playerX, playerY);
        minimapCtx.rotate(angle);

        // Draw location arrow icon
        minimapCtx.fillStyle = '#00f7ff';
        minimapCtx.strokeStyle = '#ffffff';
        minimapCtx.lineWidth = 1;

        // Arrow shape (pointing up, will be rotated by angle)
        minimapCtx.beginPath();
        minimapCtx.moveTo(0, -8); // tip
        minimapCtx.lineTo(-5, 5); // left base
        minimapCtx.lineTo(0, 2); // center notch
        minimapCtx.lineTo(5, 5); // right base
        minimapCtx.closePath();
        minimapCtx.fill();
        minimapCtx.stroke();

        minimapCtx.restore();
    }
}

// Draw damage numbers
function drawDamageNumbers() {
    const currentTime = Date.now();
    
    // Filter out expired damage numbers
    damageNumbers = damageNumbers.filter(dmg => {
        const elapsed = currentTime - dmg.startTime;
        return elapsed < dmg.duration;
    });

    // Draw each damage number
    damageNumbers.forEach(dmg => {
        const elapsed = currentTime - dmg.startTime;
        const progress = elapsed / dmg.duration;
        
        // Float upward and fade out
        const offsetY = -30 - (progress * 50); // Rise up 50 pixels
        const opacity = 1 - progress; // Fade out
        
        ctx.save();
        
        // Draw damage number with outline
        ctx.font = 'bold 24px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        
        // Black outline for visibility
        ctx.strokeStyle = `rgba(0, 0, 0, ${opacity})`;
        ctx.lineWidth = 4;
        ctx.strokeText(dmg.damage.toString(), dmg.x, dmg.y + offsetY);
        
        // Yellow fill for damage
        ctx.fillStyle = `rgba(255, 215, 0, ${opacity})`;
        ctx.fillText(dmg.damage.toString(), dmg.x, dmg.y + offsetY);
        
        ctx.restore();
    });
}

// Draw bullets with enhanced trail and spark effects
function drawBullets() {
    const currentTime = Date.now();

    gameState.bullets.forEach(bullet => {
        ctx.save();

        // Translate to bullet position
        ctx.translate(bullet.x, bullet.y);

        // Initialize bullet creation time if not set
        if (!bullet.createdAt) {
            bullet.createdAt = currentTime;
        }

        // Calculate animation time
        const animationTime = (currentTime - bullet.createdAt) * 0.01;
        const speed = Math.sqrt(bullet.vx * bullet.vx + bullet.vy * bullet.vy);

        // Rotate bullet based on movement direction and add spinning animation
        const rotationAngle = Math.atan2(bullet.vy, bullet.vx) + animationTime * 0.3;
        ctx.rotate(rotationAngle);

        // Smaller pulsing effect
        const pulseScale = 1 + Math.sin(animationTime * 0.8) * 0.1;
        ctx.scale(pulseScale, pulseScale);

        // Reduced glow effect
        const baseGlow = 4 + (speed * 0.2);
        const glowIntensity = baseGlow + Math.sin(animationTime * 0.6) * 1;
        ctx.shadowColor = '#FFD700';
        ctx.shadowBlur = glowIntensity;

        // Smaller bullet trail
        const trailLength = Math.min(8, 4 + speed * 0.3);
        const gradient = ctx.createLinearGradient(-trailLength, 0, 0, 0);
        gradient.addColorStop(0, 'rgba(255, 100, 0, 0)');
        gradient.addColorStop(0.5, 'rgba(255, 200, 0, 0.4)');
        gradient.addColorStop(1, 'rgba(255, 255, 0, 0.8)');

        ctx.strokeStyle = gradient;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-trailLength, 0);
        ctx.lineTo(0, 0);
        ctx.stroke();

        // Smaller animated main bullet body
        ctx.shadowBlur = glowIntensity;

        // Outer bullet shell (smaller)
        ctx.fillStyle = '#FFD700';
        ctx.beginPath();
        ctx.arc(0, 0, 2, 0, Math.PI * 2);
        ctx.fill();

        // Smaller inner energy core
        ctx.save();
        ctx.rotate(-animationTime * 1.2);
        ctx.fillStyle = '#FFFF80';
        ctx.beginPath();
        ctx.arc(0, 0, 1.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Smaller bright center
        ctx.shadowBlur = 0;
        const flickerIntensity = 0.8 + Math.sin(animationTime * 1.2) * 0.2;
        ctx.fillStyle = `rgba(255, 255, 255, ${flickerIntensity})`;
        ctx.beginPath();
        ctx.arc(-0.2, -0.2, 0.8, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
    });
}

// Advanced realistic muzzle flash system
function drawMuzzleFlash(ctx, weaponImg, gunScale, intensity) {
    ctx.save();

    // Position at weapon tip (closer to match bullet spawn)
    const flashX = 0;
    const flashY = -weaponImg.height * gunScale / 2 + 8; // Moved closer to weapon body

    ctx.translate(flashX, flashY);
    ctx.globalAlpha = intensity;

    // Dynamic flash properties
    const time = Date.now() * 0.01;
    const baseSize = 4;
    const maxSize = baseSize * 1.5;

    // Multi-layer flash for depth
    for (let layer = 0; layer < 3; layer++) {
        ctx.save();

        // Random rotation for each layer
        ctx.rotate((Math.random() - 0.5) * 0.4);

        const layerSize = maxSize - (layer * 0.8);
        const layerAlpha = (1 - layer * 0.3) * intensity;

        // Create dynamic gradient
        const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, layerSize);

        if (layer === 0) {
            // Outer orange flame
            gradient.addColorStop(0, `rgba(255, 255, 255, ${layerAlpha})`);
            gradient.addColorStop(0.3, `rgba(255, 200, 0, ${layerAlpha * 0.9})`);
            gradient.addColorStop(0.7, `rgba(255, 100, 0, ${layerAlpha * 0.6})`);
            gradient.addColorStop(1, `rgba(255, 50, 0, 0)`);
        } else if (layer === 1) {
            // Middle bright core
            gradient.addColorStop(0, `rgba(255, 255, 255, ${layerAlpha})`);
            gradient.addColorStop(0.4, `rgba(255, 255, 100, ${layerAlpha * 0.8})`);
            gradient.addColorStop(1, `rgba(255, 200, 0, 0)`);
        } else {
            // Inner white hot core
            gradient.addColorStop(0, `rgba(255, 255, 255, ${layerAlpha})`);
            gradient.addColorStop(1, `rgba(255, 255, 255, 0)`);
        }

        ctx.fillStyle = gradient;

        // Draw irregular flash shape
        ctx.beginPath();
        const points = 8;
        for (let i = 0; i < points; i++) {
            const angle = (i / points) * Math.PI * 2;
            const randomRadius = layerSize * (0.5 + Math.random() * 0.5);
            const x = Math.cos(angle) * randomRadius;
            const y = Math.sin(angle) * randomRadius;

            if (i === 0) {
                ctx.moveTo(x, y);
            } else {
                ctx.lineTo(x, y);
            }
        }
        ctx.closePath();
        ctx.fill();

        ctx.restore();
    }

    // Add flying sparks
    ctx.globalAlpha = intensity * 0.8;
    for (let i = 0; i < 6; i++) {
        const sparkAngle = Math.random() * Math.PI * 2;
        const sparkDistance = 2 + Math.random() * 6;
        const sparkX = Math.cos(sparkAngle) * sparkDistance;
        const sparkY = Math.sin(sparkAngle) * sparkDistance;
        const sparkSize = 0.3 + Math.random() * 0.5;

        // Spark trail
        ctx.strokeStyle = `rgba(255, ${150 + Math.random() * 105}, 0, ${0.6 + Math.random() * 0.4})`;
        ctx.lineWidth = sparkSize;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(sparkX, sparkY);
        ctx.stroke();

        // Spark head
        ctx.fillStyle = `rgba(255, 255, ${100 + Math.random() * 155}, ${0.8 + Math.random() * 0.2})`;
        ctx.beginPath();
        ctx.arc(sparkX, sparkY, sparkSize, 0, Math.PI * 2);
        ctx.fill();
    }

    // Smoke wisps (very subtle)
    ctx.globalAlpha = intensity * 0.3;
    for (let i = 0; i < 3; i++) {
        const smokeX = (Math.random() - 0.5) * 3;
        const smokeY = -1 - Math.random() * 2;
        const smokeSize = 1 + Math.random();

        ctx.fillStyle = `rgba(100, 100, 100, ${0.2 + Math.random() * 0.2})`;
        ctx.beginPath();
        ctx.arc(smokeX, smokeY, smokeSize, 0, Math.PI * 2);
        ctx.fill();
    }

    ctx.restore();
}

// Helper functions for color manipulation
function lightenColor(color, percent) {
    // Simple color lightening - for more complex colors, would need proper color parsing
    if (color.startsWith('hsl')) {
        return color.replace(/(\d+)%\)/, (match, p1) => `${Math.min(100, parseInt(p1) + percent)}%)`);
    }
    return color;
}

function darkenColor(color, percent) {
    // Simple color darkening - for more complex colors, would need proper color parsing
    if (color.startsWith('hsl')) {
        return color.replace(/(\d+)%\)/, (match, p1) => `${Math.max(0, parseInt(p1) - percent)}%)`);
    }
    return color;
}

// UI Updates
function updateUI() {
    updatePlayerCount();
    updatePlayerStats();
}

function updatePlayerCount() {
    const playerCount = Object.keys(gameState.players).length;
    const playerCountElement = document.getElementById('playerCountValue');
    if (playerCountElement) {
        playerCountElement.textContent = playerCount;
    }
}

function updateFortzDisplay() {
    const fortzElement = document.getElementById('fortzAmount');
    if (fortzElement) {
        fortzElement.textContent = gameState.fortzCurrency;
    }
}

// Enhanced Shop Functions with Modern Square Design
function drawShop() {
    // Determine which context to use (game canvas or lobby canvas)
    let currentCtx = ctx;
    let currentCanvas = canvas;

    if (gameState.isInLobby) {
        const lobbyCanvas = document.getElementById('lobbyBackground');
        if (lobbyCanvas) {
            currentCtx = lobbyCanvas.getContext('2d');
            currentCanvas = lobbyCanvas;
        }
    }

    // Save context
    currentCtx.save();
    currentCtx.setTransform(1, 0, 0, 1, 0, 0); // Reset transformations for UI

    // Clear any existing click areas when drawing shop
    window.shopClickAreas = {};

    // Full-screen shop background - completely full screen in dev mode
    const time = Date.now() * 0.001;
    const topBarHeight = 0; // Remove top bar space for full screen

    // Enhanced multi-layer gradient background with depth
    const bgGradient = currentCtx.createRadialGradient(
        currentCanvas.width / 2, currentCanvas.height / 2, 0,
        currentCanvas.width / 2, currentCanvas.height / 2, Math.max(currentCanvas.width, currentCanvas.height)
    );
    bgGradient.addColorStop(0, 'rgba(30, 35, 60, 0.98)');
    bgGradient.addColorStop(0.3, 'rgba(20, 25, 45, 0.98)');
    bgGradient.addColorStop(0.7, 'rgba(15, 15, 30, 0.98)');
    bgGradient.addColorStop(1, 'rgba(5, 5, 15, 0.98)');
    currentCtx.fillStyle = bgGradient;
    currentCtx.fillRect(0, 0, currentCanvas.width, currentCanvas.height);

    // Add subtle animated overlay patterns
    drawShopOverlayPatterns(time, currentCtx, currentCanvas);

    // Enhanced tech grid pattern for the shop area
    drawEnhancedTechGrid(time, currentCtx, currentCanvas, 0);

    // Full-screen shop panel dimensions
    const panelX = 0;
    const panelY = 0;
    const panelWidth = currentCanvas.width;
    const panelHeight = currentCanvas.height;

    // Add enhanced ambient lighting effects with particles
    drawEnhancedAmbientEffects(time, currentCtx, currentCanvas);

    // Top bar with currency and leave icon - enhanced styling
    const topBarGradient = currentCtx.createLinearGradient(0, 0, 0, 80);
    topBarGradient.addColorStop(0, 'rgba(0, 15, 25, 0.9)');
    topBarGradient.addColorStop(1, 'rgba(0, 5, 15, 0.7)');
    currentCtx.fillStyle = topBarGradient;
    currentCtx.fillRect(0, 0, currentCanvas.width, 80);

    // Enhanced currency display in upper right
    const creditPulse = 1 + Math.sin(time * 3) * 0.03;
    const creditGlow = 0.8 + Math.sin(time * 4) * 0.2;

    // Currency background panel
    const currencyPanelWidth = 250;
    const currencyPanelHeight = 50;
    const currencyPanelX = currentCanvas.width - currencyPanelWidth - 20;
    const currencyPanelY = 15;

    // Panel gradient background
    const panelGradient = currentCtx.createLinearGradient(
        currencyPanelX, currencyPanelY,
        currencyPanelX + currencyPanelWidth, currencyPanelY + currencyPanelHeight
    );
    panelGradient.addColorStop(0, 'rgba(255, 215, 0, 0.2)');
    panelGradient.addColorStop(0.5, 'rgba(255, 185, 0, 0.15)');
    panelGradient.addColorStop(1, 'rgba(200, 150, 0, 0.1)');

    currentCtx.fillStyle = panelGradient;
    currentCtx.fillRect(currencyPanelX, currencyPanelY, currencyPanelWidth, currencyPanelHeight);

    // Panel border with glow
    currentCtx.strokeStyle = `rgba(255, 215, 0, ${creditGlow})`;
    currentCtx.lineWidth = 2;
    currentCtx.shadowBlur = 8;
    currentCtx.shadowColor = '#FFD700';
    currentCtx.strokeRect(currencyPanelX, currencyPanelY, currencyPanelWidth, currencyPanelHeight);
    currentCtx.shadowBlur = 0;

    // Currency icon
    currentCtx.fillStyle = `rgba(255, 215, 0, ${creditGlow})`;
    currentCtx.font = 'bold 20px "Courier New", monospace';
    currentCtx.textAlign = 'left';
    currentCtx.textBaseline = 'middle';
    currentCtx.shadowBlur = 6;
    currentCtx.shadowColor = '#FFD700';
    currentCtx.fillText('⚡', currencyPanelX + 15, currencyPanelY + 32);

    // Currency text with enhanced styling
    currentCtx.save();
    currentCtx.scale(creditPulse, creditPulse);
    currentCtx.fillStyle = `rgba(255, 255, 255, ${creditGlow})`;
    currentCtx.font = 'bold 18px "Courier New", monospace';
    currentCtx.textAlign = 'right';
    currentCtx.shadowBlur = 6;
    currentCtx.shadowColor = '#FFD700';
    const creditText = `${gameState.fortzCurrency.toLocaleString()} FORTZ`;
    const textX = (currencyPanelX + currencyPanelWidth - 15) / creditPulse;
    const textY = (currencyPanelY + 32) / creditPulse;
    currentCtx.fillText(creditText, textX, textY);
    currentCtx.restore();
    currentCtx.shadowBlur = 0;

    // Leave icon on the left side of the top bar - show only when shop is open
    const showLeaveIcon = gameState.showShop;
    if (showLeaveIcon) {
        const leaveIconSize = 30;
        const leaveIconX = 40;
        const leaveIconY = (topBarHeight - leaveIconSize) / 2;

        // Add a click area for the leave icon
        if (!window.shopClickAreas) window.shopClickAreas = {};
        window.shopClickAreas['leave_icon'] = {
            x: leaveIconX - 5, y: leaveIconY - 5, width: leaveIconSize + 10, height: leaveIconSize + 10,
            action: gameState.isInLobby ? 'close_shop' : 'leave_lobby'
        };

        // Draw leave icon with subtle hover effect
        const iconColor = '#FF4500'; // Orange-red
        const iconHoverColor = '#FF6347'; // Tomato
        const isMouseOverLeaveIcon = gameState.mouse &&
                                     gameState.mouse.x >= leaveIconX && gameState.mouse.x <= leaveIconX + leaveIconSize &&
                                     gameState.mouse.y >= leaveIconY && gameState.mouse.y <= leaveIconY + leaveIconSize;

        currentCtx.fillStyle = isMouseOverLeaveIcon ? iconHoverColor : iconColor;
        currentCtx.shadowColor = currentCtx.fillStyle;
        currentCtx.shadowBlur = isMouseOverLeaveIcon ? 15 : 8;
        currentCtx.font = `bold ${leaveIconSize}px "Font Awesome 6 Free"`; // Assuming Font Awesome is loaded
        currentCtx.textAlign = 'center';
        currentCtx.textBaseline = 'middle';
        currentCtx.fillText('\uf08b', leaveIconX + leaveIconSize / 2, leaveIconY + leaveIconSize / 2); // fa-arrow-right-from-bracket
        currentCtx.shadowBlur = 0;
    }

    // Close instruction
    currentCtx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    currentCtx.font = 'bold 14px "Courier New", monospace';
    currentCtx.textAlign = 'right';
    const closeText = gameState.isInLobby ? '[CLICK SHOP TO EXIT]' : '[PRESS B TO EXIT]';
    currentCtx.fillText(closeText, currentCanvas.width - 40, topBarHeight + 25);

    // Initialize scroll offsets if not exists
    if (typeof window.shopScrollOffsetX === 'undefined') {
        window.shopScrollOffsetX = 0;
    }
    if (typeof window.shopScrollOffsetY === 'undefined') {
        window.shopScrollOffsetY = 0;
    }
    if (typeof window.shopTargetScrollOffsetY === 'undefined') {
        window.shopTargetScrollOffsetY = window.shopScrollOffsetY;
    }

    // Apply smooth vertical scrolling animation (same smoothing as horizontal)
    const verticalSmoothingFactor = 0.15;
    const verticalScrollDiff = window.shopTargetScrollOffsetY - window.shopScrollOffsetY;
    if (Math.abs(verticalScrollDiff) > 1) {
        window.shopScrollOffsetY += verticalScrollDiff * verticalSmoothingFactor;
    } else {
        window.shopScrollOffsetY = window.shopTargetScrollOffsetY;
    }

    // Draw all items in order: blue to red, bodies then weapons for each color
    const startX = 40 - window.shopScrollOffsetX;
    const startY = 120 - window.shopScrollOffsetY; // Move content down to account for top bar
    const itemsPerRow = 2; // Fixed to 2 boxes per row

    drawAllShopItems(startX, startY, time, currentCtx, itemsPerRow);

    // Enhanced close button in top right corner
    const closeButtonSize = 50;
    const closeButtonX = currentCanvas.width - closeButtonSize - 280; // Position next to currency panel
    const closeButtonY = 15;

    // Check if mouse is over close button for hover effect
    const mouseOverClose = gameState.mouse &&
        gameState.mouse.x >= closeButtonX && gameState.mouse.x <= closeButtonX + closeButtonSize &&
        gameState.mouse.y >= closeButtonY && gameState.mouse.y <= closeButtonY + closeButtonSize;

    const hoverScale = mouseOverClose ? 1.1 : 1.0;
    const hoverOpacity = mouseOverClose ? 1.0 : 0.8;
    const hoverGlow = mouseOverClose ? 15 : 8;

    currentCtx.save();
    currentCtx.translate(closeButtonX + closeButtonSize/2, closeButtonY + closeButtonSize/2);
    currentCtx.scale(hoverScale, hoverScale);
    currentCtx.translate(-closeButtonSize/2, -closeButtonSize/2);

    // Close button gradient background
    const closeGradient = currentCtx.createRadialGradient(
        closeButtonSize/2, closeButtonSize/2, 0,
        closeButtonSize/2, closeButtonSize/2, closeButtonSize/2
    );
    closeGradient.addColorStop(0, `rgba(255, 120, 120, ${hoverOpacity})`);
    closeGradient.addColorStop(0.7, `rgba(255, 80, 80, ${hoverOpacity * 0.8})`);
    closeGradient.addColorStop(1, `rgba(200, 50, 50, ${hoverOpacity * 0.6})`);

    currentCtx.fillStyle = closeGradient;
    currentCtx.fillRect(0, 0, closeButtonSize, closeButtonSize);

    // Close button border with glow
    currentCtx.strokeStyle = `rgba(255, 100, 100, ${hoverOpacity})`;
    currentCtx.lineWidth = 2;
    currentCtx.shadowBlur = hoverGlow;
    currentCtx.shadowColor = '#ff6464';
    currentCtx.strokeRect(0, 0, closeButtonSize, closeButtonSize);
    currentCtx.shadowBlur = 0;

    // Enhanced close button X with better styling
    currentCtx.strokeStyle = `rgba(255, 255, 255, ${hoverOpacity})`;
    currentCtx.lineWidth = mouseOverClose ? 4 : 3;
    currentCtx.lineCap = 'round';
    currentCtx.shadowBlur = 3;
    currentCtx.shadowColor = '#ffffff';
    currentCtx.beginPath();
    currentCtx.moveTo(15, 15);
    currentCtx.lineTo(35, 35);
    currentCtx.moveTo(35, 15);
    currentCtx.lineTo(15, 35);
    currentCtx.stroke();
    currentCtx.shadowBlur = 0;

    currentCtx.restore();

    // Store close button click area
    if (!window.shopClickAreas) window.shopClickAreas = {};
    window.shopClickAreas.closeButton = {
        x: closeButtonX,
        y: closeButtonY,
        width: closeButtonSize,
        height: closeButtonSize,
        action: 'close'
    };



    currentCtx.restore();
}

// Enhanced tech grid background for modern shop styling
function drawEnhancedTechGrid(time, currentCtx, currentCanvas, topOffset = 0) {
    currentCtx.save();

    // Multi-layered animated grid lines
    const gridLayers = [
        { size: 60, opacity: 0.15, speed: 0.5, color: [0, 247, 255] },
        { size: 40, opacity: 0.1, speed: 1.0, color: [100, 200, 255] },
        { size: 20, opacity: 0.05, speed: 1.5, color: [150, 150, 255] }
    ];

    gridLayers.forEach((layer, layerIndex) => {
        const offsetX = (time * layer.speed * 20) % layer.size;
        const offsetY = (time * layer.speed * 15) % layer.size;

        currentCtx.strokeStyle = `rgba(${layer.color[0]}, ${layer.color[1]}, ${layer.color[2]}, ${layer.opacity})`;
        currentCtx.lineWidth = layerIndex === 0 ? 1.5 : 1;

        // Vertical lines
        for (let x = -layer.size + offsetX; x < currentCanvas.width + layer.size; x += layer.size) {
            currentCtx.beginPath();
            currentCtx.moveTo(x, topOffset);
            currentCtx.lineTo(x, currentCanvas.height);
            currentCtx.stroke();
        }

        // Horizontal lines
        for (let y = -layer.size + offsetY + topOffset; y < currentCanvas.height + layer.size; y += layer.size) {
            currentCtx.beginPath();
            currentCtx.moveTo(0, y);
            currentCtx.lineTo(currentCanvas.width, y);
            currentCtx.stroke();
        }
    });

    // Enhanced animated data nodes with particle effects
    for (let i = 0; i < 25; i++) {
        const x = (currentCanvas.width * (i * 0.157 + time * 0.008)) % (currentCanvas.width + 100);
        const y = topOffset + ((currentCanvas.height - topOffset) * (i * 0.243 + time * 0.006)) % (currentCanvas.height - topOffset + 100);
        const size = 2 + Math.sin(time * 4 + i) * 0.8;
        const opacity = 0.6 + Math.sin(time * 2 + i * 1.5) * 0.4;

        // Node glow effect
        const nodeGradient = currentCtx.createRadialGradient(x, y, 0, x, y, size * 4);
        nodeGradient.addColorStop(0, `rgba(0, 247, 255, ${opacity})`);
        nodeGradient.addColorStop(0.5, `rgba(0, 247, 255, ${opacity * 0.3})`);
        nodeGradient.addColorStop(1, `rgba(0, 247, 255, 0)`);

        currentCtx.fillStyle = nodeGradient;
        currentCtx.beginPath();
        currentCtx.arc(x, y, size * 4, 0, Math.PI * 2);
        currentCtx.fill();

        // Core node
        currentCtx.fillStyle = `rgba(255, 255, 255, ${opacity * 0.8})`;
        currentCtx.beginPath();
        currentCtx.arc(x, y, size, 0, Math.PI * 2);
        currentCtx.fill();

        // Enhanced data streams with curves
        if (i % 2 === 0) {
            const streamLength = 50 + Math.sin(time + i) * 20;
            const streamAngle = time * 0.5 + i;
            const endX = x + Math.cos(streamAngle) * streamLength;
            const endY = y + Math.sin(streamAngle) * streamLength;

            currentCtx.strokeStyle = `rgba(0, 247, 255, ${opacity * 0.4})`;
            currentCtx.lineWidth = 2;
            currentCtx.shadowBlur = 5;
            currentCtx.shadowColor = '#00f7ff';
            currentCtx.beginPath();
            currentCtx.moveTo(x, y);
            currentCtx.quadraticCurveTo(
                x + Math.cos(streamAngle + 0.5) * streamLength * 0.5,
                y + Math.sin(streamAngle + 0.5) * streamLength * 0.5,
                endX, endY
            );
            currentCtx.stroke();
            currentCtx.shadowBlur = 0;
        }
    }

    currentCtx.restore();
}

// Add enhanced overlay patterns for visual depth
function drawShopOverlayPatterns(time, currentCtx, currentCanvas) {
    currentCtx.save();

    // Animated hexagonal pattern overlay
    const hexSize = 40;
    const hexSpacing = hexSize * 1.5;
    currentCtx.strokeStyle = 'rgba(0, 247, 255, 0.08)';
    currentCtx.lineWidth = 1;

    for (let x = -hexSize; x < currentCanvas.width + hexSize; x += hexSpacing) {
        for (let y = -hexSize; y < currentCanvas.height + hexSize; y += hexSpacing * 0.866) {
            const offsetX = (y / (hexSpacing * 0.866)) % 2 === 0 ? 0 : hexSpacing / 2;
            const hexX = x + offsetX + Math.sin(time * 0.5 + x * 0.01) * 3;
            const hexY = y + Math.cos(time * 0.3 + y * 0.01) * 2;

            drawHexagon(currentCtx, hexX, hexY, hexSize * 0.6);
        }
    }

    currentCtx.restore();
}

function drawHexagon(ctx, x, y, size) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i;
        const hexX = x + size * Math.cos(angle);
        const hexY = y + size * Math.sin(angle);
        if (i === 0) {
            ctx.moveTo(hexX, hexY);
        } else {
            ctx.lineTo(hexX, hexY);
        }
    }
    ctx.closePath();
    ctx.stroke();
}

// Enhanced ambient lighting effects with particles
function drawEnhancedAmbientEffects(time, currentCtx, currentCanvas) {
    currentCtx.save();

    // Enhanced floating light orbs with trails
    for (let i = 0; i < 12; i++) {
        const x = (currentCanvas.width * 0.05) + (currentCanvas.width * 0.9 * (i / 11)) + Math.sin(time * 0.4 + i) * 50;
        const y = 80 + Math.cos(time * 0.25 + i * 1.5) * 80 + Math.sin(time * 0.8 + i) * 20;
        const size = 18 + Math.sin(time * 1.5 + i) * 8;
        const opacity = 0.15 + Math.sin(time * 0.7 + i) * 0.08;
        const hue = (i * 30 + time * 20) % 360;

        // Orb trail effect
        for (let trail = 0; trail < 5; trail++) {
            const trailX = x - Math.sin(time * 0.4 + i) * trail * 8;
            const trailY = y - Math.cos(time * 0.25 + i * 1.5) * trail * 6;
            const trailSize = size * (1 - trail * 0.15);
            const trailOpacity = opacity * (1 - trail * 0.2);

            const trailGradient = currentCtx.createRadialGradient(
                trailX, trailY, 0,
                trailX, trailY, trailSize * 3
            );
            trailGradient.addColorStop(0, `hsla(${hue}, 70%, 70%, ${trailOpacity})`);
            trailGradient.addColorStop(0.7, `hsla(${hue}, 60%, 50%, ${trailOpacity * 0.3})`);
            trailGradient.addColorStop(1, `hsla(${hue}, 50%, 30%, 0)`);

            currentCtx.fillStyle = trailGradient;
            currentCtx.beginPath();
            currentCtx.arc(trailX, trailY, trailSize * 3, 0, Math.PI * 2);
            currentCtx.fill();
        }
    }

    // Enhanced scan lines with varying intensities
    const scanSpeed = time * 60;
    for (let y = (scanSpeed % 12); y < currentCanvas.height; y += 12) {
        const intensity = 0.04 + Math.sin(y * 0.02 + time * 2) * 0.02;
        currentCtx.strokeStyle = `rgba(0, 247, 255, ${intensity})`;
        currentCtx.lineWidth = 1;
        currentCtx.beginPath();
        currentCtx.moveTo(0, y);
        currentCtx.lineTo(currentCanvas.width, y);
        currentCtx.stroke();
    }

    // Floating particles
    for (let i = 0; i < 20; i++) {
        const particleX = (currentCanvas.width * (i * 0.123 + time * 0.01)) % (currentCanvas.width + 50);
        const particleY = (currentCanvas.height * (i * 0.456 + time * 0.008)) % (currentCanvas.height + 50);
        const particleSize = 1 + Math.sin(time * 3 + i) * 0.5;
        const particleOpacity = 0.3 + Math.sin(time * 2 + i * 2) * 0.2;

        currentCtx.fillStyle = `rgba(255, 255, 255, ${particleOpacity})`;
        currentCtx.shadowBlur = 4;
        currentCtx.shadowColor = 'rgba(255, 255, 255, 0.5)';
        currentCtx.beginPath();
        currentCtx.arc(particleX, particleY, particleSize, 0, Math.PI * 2);
        currentCtx.fill();
    }

    currentCtx.shadowBlur = 0;
    currentCtx.restore();
}

function drawShopCategory(title, items, prices, x, y, type) {
    // Category title
    ctx.fillStyle = '#00f7ff';
    ctx.font = 'bold 18px Arial';
    ctx.textAlign = 'left';
    ctx.fillText(title, x, y);

    // Initialize owned items if not exists
    if (!gameState.ownedItems) {
        gameState.ownedItems = {
            color: ['blue'],
            body: ['body_halftrack'],
            weapon: ['turret_01_mk1']
        };
    }

    let displayIndex = 0;
    // Items - only show items with successfully loaded images
    items.forEach((item, index) => {
        // Check if item has valid images
        const hasValidImage = type === 'color' ?
            (tankImages[item] && Object.keys(tankImages[item]).length > 0) :
            type === 'body' ?
            (tankImages[gameState.selectedTank.color]?.[item] && tankImages[gameState.selectedTank.color][item] !== null) :
            (weaponImages[gameState.selectedTank.color]?.[item] && weaponImages[gameState.selectedTank.color][item] !== null);

        if (!hasValidImage) return; // Skip items without valid images

        const itemY = y + 30 + (displayIndex * 60);
        const price = prices[item];
        const isSelected = gameState.selectedTank[type] === item;
        const canAfford = gameState.fortzCurrency >= price;
        const isOwned = price === 0 || gameState.ownedItems[type]?.includes(item);

        // Item background
        ctx.fillStyle = isSelected ? 'rgba(0, 247, 255, 0.3)' : 'rgba(255, 255, 255, 0.1)';
        ctx.fillRect(x, itemY - 20, 200, 50);

        // Item border
        ctx.strokeStyle = isSelected ? '#00f7ff' : '#666';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, itemY - 20, 200, 50);

        // Item name
        ctx.fillStyle = isOwned ? '#ffffff' : (canAfford ? '#cccccc' : '#666666');
        ctx.font = '14px Arial';
        ctx.fillText(item.replace('_', ' ').replace('turret', 'T').replace('mk', 'MK'), x + 10, itemY - 2);

        // Price/Status
        if (isOwned) {
            ctx.fillStyle = '#00ff00';
            ctx.fillText(isSelected ? 'EQUIPPED' : 'OWNED', x + 10, itemY + 15);
        } else {
            ctx.fillStyle = canAfford ? '#FFD700' : '#ff6666';
            ctx.fillText(`${price} F`, x + 10, itemY + 15);
        }

        // Store click area for this item
        if (!window.shopClickAreas) window.shopClickAreas = {};
        window.shopClickAreas[`${type}_${displayIndex}`] = {
            x: x, y: itemY - 20, width: 200, height: 50,
            type: type, item: item, price: price, isOwned: isOwned, canAfford: canAfford
        };

        displayIndex++;
    });
}

// Helper function to get color-based styling
function getColorStyle(itemColor) {
    switch(itemColor) {
        case 'blue':
            return {
                r: 30, g: 144, b: 255,
                textColor: '#1E90FF'
            }; // Dodger blue
        case 'camo':
            return {
                r: 34, g: 139, b: 34,
                textColor: '#32CD32'
            }; // Forest green
        case 'desert':
            return {
                r: 255, g: 215, b: 0,
                textColor: '#FFD700'
            }; // Gold
        case 'purple':
            return {
                r: 147, g: 0, b: 211,
                textColor: '#9400D3'
            }; // Dark violet
        case 'red':
            return {
                r: 220, g: 20, b: 60,
                textColor: '#DC143C'
            }; // Crimson
        default:
            return {
                r: 100, g: 100, b: 100,
                textColor: '#888888'
            }; // Gray fallback
    }
}

// Helper function to get consistent viewport width
function getViewportWidth() {
    const currentCanvas = gameState.isInLobby ?
        (document.getElementById('lobbyBackground') || canvas) : canvas;
    return currentCanvas.width - 80;
}

// Create HTML scroll buttons for each shop row
function createRowScrollButtons(color, rowY, squareSize, itemCount, canvasWidth) {
    // Remove existing buttons for this color
    const existingLeftBtn = document.getElementById(`leftBtn_${color}`);
    const existingRightBtn = document.getElementById(`rightBtn_${color}`);
    if (existingLeftBtn) existingLeftBtn.remove();
    if (existingRightBtn) existingRightBtn.remove();

    // Calculate if scrolling is possible
    const totalRowWidth = itemCount * (squareSize + SHOP_GRID_SPACING);
    const viewportWidth = canvasWidth - 160;

    // Initialize scroll offsets if they don't exist
    if (!window.shopRowScrollOffsets) window.shopRowScrollOffsets = {};
    if (!window.shopTargetScrollOffsets) window.shopTargetScrollOffsets = {};
    if (typeof window.shopRowScrollOffsets[color] === 'undefined') {
        window.shopRowScrollOffsets[color] = 0;
    }
    if (typeof window.shopTargetScrollOffsets[color] === 'undefined') {
        window.shopTargetScrollOffsets[color] = 0;
    }

    const currentOffset = window.shopTargetScrollOffsets[color];
    const targetOffset = window.shopTargetScrollOffsets[color];
    const maxScroll = Math.max(0, totalRowWidth - viewportWidth);
    const canScrollLeft = targetOffset > 5;
    const canScrollRight = targetOffset < (maxScroll - 5) && totalRowWidth > viewportWidth;

    console.log(`Button state for ${color}: offset=${targetOffset}, max=${maxScroll}, canLeft=${canScrollLeft}, canRight=${canScrollRight}`);

    // Get the correct canvas container
    const canvas = gameState.isInLobby ?
        document.getElementById('lobbyBackground') :
        document.getElementById('gameCanvas');
    if (!canvas) return;

    // Create button container if it doesn't exist
    let buttonContainer = document.getElementById('shopScrollButtons');
    if (!buttonContainer) {
        buttonContainer = document.createElement('div');
        buttonContainer.id = 'shopScrollButtons';
        buttonContainer.style.position = 'absolute';
        buttonContainer.style.top = '0';
        buttonContainer.style.left = '0';
        buttonContainer.style.pointerEvents = 'none';
        buttonContainer.style.zIndex = '1000';
        canvas.parentElement.appendChild(buttonContainer);
    }

    const arrowSize = 60;
    const arrowY = rowY + squareSize / 2 - arrowSize / 2;

    // Left scroll button
    const leftBtn = document.createElement('button');
    leftBtn.id = `leftBtn_${color}`;
    leftBtn.innerHTML = '◄';
    leftBtn.style.position = 'absolute';
    leftBtn.style.left = '15px';
    leftBtn.style.top = `${arrowY}px`;
    leftBtn.style.width = `${arrowSize}px`;
    leftBtn.style.height = `${arrowSize}px`;
    leftBtn.style.borderRadius = '50%';
    leftBtn.style.border = '4px solid #FFD700';
    leftBtn.style.background = canScrollLeft ?
        'radial-gradient(circle, #FFD700 0%, #FF8C00 100%)' :
        'radial-gradient(circle, #666 0%, #444 100%)';
    leftBtn.style.color = canScrollLeft ? '#000' : '#888';
    leftBtn.style.fontSize = '24px';
    leftBtn.style.fontWeight = 'bold';
    leftBtn.style.cursor = canScrollLeft ? 'pointer' : 'not-allowed';
    leftBtn.style.pointerEvents = 'auto';
    leftBtn.style.opacity = canScrollLeft ? '1' : '0.3';
    leftBtn.style.zIndex = '1001';
    leftBtn.disabled = !canScrollLeft;

    // Right scroll button
    const rightBtn = document.createElement('button');
    rightBtn.id = `rightBtn_${color}`;
    rightBtn.innerHTML = '►';
    rightBtn.style.position = 'absolute';
    rightBtn.style.left = `${canvasWidth - arrowSize - 15}px`;
    rightBtn.style.top = `${arrowY}px`;
    rightBtn.style.width = `${arrowSize}px`;
    rightBtn.style.height = `${arrowSize}px`;
    rightBtn.style.borderRadius = '50%';
    rightBtn.style.border = '4px solid #FFD700';
    rightBtn.style.background = canScrollRight ?
        'radial-gradient(circle, #FFD700 0%, #FF8C00 100%)' :
        'radial-gradient(circle, #666 0%, #444 100%)';
    rightBtn.style.color = canScrollRight ? '#000' : '#888';
    rightBtn.style.fontSize = '24px';
    rightBtn.style.fontWeight = 'bold';
    rightBtn.style.cursor = canScrollRight ? 'pointer' : 'not-allowed';
    rightBtn.style.pointerEvents = 'auto';
    rightBtn.style.opacity = canScrollRight ? '1' : '0.3';
    rightBtn.style.zIndex = '1001';
    rightBtn.disabled = !canScrollRight;

    // Add click handlers
    leftBtn.addEventListener('click', () => {
        if (canScrollLeft) {
            scrollShopRow(color, 'left');
        }
    });

    rightBtn.addEventListener('click', () => {
        if (canScrollRight) {
            scrollShopRow(color, 'right');
        }
    });

    // Add buttons to container
    buttonContainer.appendChild(leftBtn);
    buttonContainer.appendChild(rightBtn);
}

// Function to handle shop row scrolling
function scrollShopRow(color, direction) {
    // Initialize scroll offsets if needed
    if (!window.shopRowScrollOffsets) {
        window.shopRowScrollOffsets = {};
    }
    if (!window.shopTargetScrollOffsets) {
        window.shopTargetScrollOffsets = {};
    }

    if (typeof window.shopRowScrollOffsets[color] === 'undefined') {
        window.shopRowScrollOffsets[color] = 0;
    }
    if (typeof window.shopTargetScrollOffsets[color] === 'undefined') {
        window.shopTargetScrollOffsets[color] = window.shopRowScrollOffsets[color];
    }

    const rowArea = window.shopRowAreas[color];
    if (!rowArea) {
        console.warn(`No row area found for color: ${color}`);
        return;
    }

    // Calculate proper viewport and scroll amounts
    const canvas = gameState.isInLobby ?
        document.getElementById('lobbyBackground') :
        document.getElementById('gameCanvas');

    if (!canvas) return;

    const viewportWidth = canvas.width - 160; // Account for arrow button space
    const itemWidth = (SHOP_SQUARE_SIZE + SHOP_GRID_SPACING); // Use consistent item width

    // LEFT button should scroll LEFT (decrease offset to move content RIGHT)
    // RIGHT button should scroll RIGHT (increase offset to move content LEFT)
    const scrollAmount = direction === 'right' ? itemWidth * 2 : -itemWidth * 2;

    // Update target scroll position
    const currentOffset = window.shopTargetScrollOffsets[color] || 0;
    window.shopTargetScrollOffsets[color] = currentOffset + scrollAmount;

    // Calculate max scroll bounds more accurately
    const totalRowWidth = rowArea.itemCount * itemWidth;
    const maxScrollX = Math.max(0, totalRowWidth - viewportWidth + 40);

    // Clamp scroll position
    window.shopTargetScrollOffsets[color] = Math.max(0, Math.min(maxScrollX, window.shopTargetScrollOffsets[color]));

    console.log(`Scrolling ${color} row ${direction}: offset ${currentOffset} -> ${window.shopTargetScrollOffsets[color]}, max: ${maxScrollX}`);
}

// Draw all shop items grouped by color in horizontal rows with independent scrolling
function drawAllShopItems(x, y, time, currentCtx, itemsPerRow = 8) {
    // Initialize owned items if not exists
    if (!gameState.ownedItems) {
        gameState.ownedItems = {
            color: ['blue'],
            body: ['body_halftrack'],
            weapon: ['turret_01_mk1']
        };
    }

    // Initialize smooth scroll system for Netflix-style browsing
    if (!window.shopRowScrollOffsets) {
        window.shopRowScrollOffsets = {};
    }
    if (!window.shopTargetScrollOffsets) {
        window.shopTargetScrollOffsets = {};
    }
    if (!window.shopScrollVelocity) {
        window.shopScrollVelocity = {};
    }

    // Use module-scope constants for consistent sizing
    const squareSize = SHOP_SQUARE_SIZE;
    const gridSpacing = SHOP_GRID_SPACING;
    const previewSize = SHOP_PREVIEW_SIZE;

    let globalDisplayIndex = 0;
    let currentRowY = y;

    // Order: blue, camo, desert, purple, red
    const colorOrder = ['blue', 'camo', 'desert', 'purple', 'red'];
    const colorNames = {
        'blue': 'BLUE',
        'camo': 'CAMO',
        'desert': 'DESERT',
        'purple': 'PURPLE',
        'red': 'RED'
    };

    // Group items by color and display each color group in its own row
    colorOrder.forEach((color, colorIndex) => {
        let colorItems = [];

        // Get color multiplier for pricing
        const colorMultiplier = TANK_CONFIG.colorMultipliers[color] || 1;

        // Collect all items for this color
        TANK_CONFIG.bodies.forEach(body => {
            const hasValidImage = tankImages[color]?.[body] && tankImages[color][body] !== null;
            if (hasValidImage) {
                colorItems.push({
                    type: 'body',
                    item: body,
                    price: TANK_CONFIG.prices.bodies[body] * colorMultiplier
                });
            }
        });

        TANK_CONFIG.weapons.forEach(weapon => {
            const hasValidImage = weaponImages[color]?.[weapon] && weaponImages[color][weapon] !== null;
            if (hasValidImage) {
                colorItems.push({
                    type: 'weapon',
                    item: weapon,
                    price: TANK_CONFIG.prices.weapons[weapon] * colorMultiplier
                });
            }
        });

        // Skip if no valid items for this color
        if (colorItems.length === 0) return;

        // Initialize smooth scroll variables for this row
        if (!window.shopRowScrollOffsets[color]) {
            window.shopRowScrollOffsets[color] = 0;
            window.shopTargetScrollOffsets[color] = 0;
            window.shopScrollVelocity[color] = 0;
        }

        // Draw color group title centered
        const canvasWidth = currentCtx.canvas.width;
        currentCtx.save();
        currentCtx.fillStyle = getColorStyle(color).textColor;
        currentCtx.font = 'bold 32px "Courier New", monospace';
        currentCtx.textAlign = 'center';
        currentCtx.shadowBlur = 8;
        currentCtx.shadowColor = getColorStyle(color).textColor;
        currentCtx.fillText(colorNames[color], canvasWidth / 2, currentRowY - 20);
        currentCtx.shadowBlur = 0;
        currentCtx.restore();

        // Create clipping area for this row
        const rowHeight = squareSize + 80; // Height of the row including text

        currentCtx.save();
        currentCtx.beginPath();
        currentCtx.rect(0, currentRowY - 10, canvasWidth, rowHeight);
        currentCtx.clip();

        // Initialize scroll offsets for this row if not set
        if (!window.shopRowScrollOffsets[color]) {
            window.shopRowScrollOffsets[color] = 0;
        }
        if (!window.shopTargetScrollOffsets[color]) {
            window.shopTargetScrollOffsets[color] = 0;
        }

        // Get current scroll offset for this row (smoothly interpolated in renderLobbyShop)
        const currentScrollOffset = window.shopRowScrollOffsets[color];

        // Debug output for first few items to verify positioning
        // if (itemIndex < 3) {
        //     console.log(`${color} item ${itemIndex}: baseX=${baseItemX}, offset=${currentScrollOffset}, finalX=${itemX}`);
        // }

        // Draw all items for this color in one scrollable row
        colorItems.forEach((itemData, itemIndex) => {
            // Apply the scroll offset correctly - subtract to move items left when scrolling right
            const baseItemX = x + itemIndex * (squareSize + gridSpacing);
            const itemX = baseItemX - currentScrollOffset;
            const itemY = currentRowY;

            // Only draw items that are visible in the viewport (with larger buffer for smooth scrolling)
            if (itemX + squareSize > -200 && itemX < canvasWidth + 200) {
                drawShopItemBox(itemX, itemY, squareSize, gridSpacing, colorItems.length, itemIndex,
                               itemData.type, itemData.item, color, itemData.price,
                               previewSize, time, currentCtx, globalDisplayIndex, color);
                globalDisplayIndex++;
            }
        });

        // Store row info for click detection
        if (!window.shopRowAreas) window.shopRowAreas = {};
        window.shopRowAreas[color] = {
            y: currentRowY - 10,
            height: rowHeight,
            itemCount: colorItems.length,
            itemWidth: SHOP_SQUARE_SIZE + SHOP_GRID_SPACING
        };

        currentCtx.restore();

        // Create HTML scroll buttons OUTSIDE the clipping area so they're always visible
        createRowScrollButtons(color, currentRowY, squareSize, colorItems.length, canvasWidth);

        // Move to next row with extra spacing between color groups
        currentRowY += squareSize + 120; // Extra spacing between color groups
    });
}

// Draw individual shop item box
function drawShopItemBox(x, y, squareSize, gridSpacing, itemsPerRow, displayIndex, type, item, color, price, previewSize, time, currentCtx, globalIndex = null, rowColor = null) {
    // Use provided x, y coordinates directly for new layout
    const itemX = x;
    const itemY = y;

    // Only mark as selected if this exact item is currently equipped (matching type, item, and color)
    const isSelected = (type === 'body' && gameState.selectedTank.body === item && gameState.selectedTank.color === color) ||
                      (type === 'weapon' && gameState.selectedTank.weapon === item && gameState.selectedTank.color === color);
    const canAfford = gameState.fortzCurrency >= price;
    // Check if item is owned - for bodies/weapons, also check if the color is owned
    let isOwned = false;
    if (type === 'body' || type === 'weapon') {
        // Item is owned if both the item and color are owned
        isOwned = (price === 0 || gameState.ownedItems[type]?.includes(item)) &&
                  (color === 'blue' || gameState.ownedItems.color?.includes(color));
    } else {
        // For colors, just check if color is owned
        isOwned = price === 0 || gameState.ownedItems.color?.includes(item);
    }

    // Calculate power level for the item
    let powerLevel = 1;
    if (type === 'weapon') {
        // Extract power level from weapon name - start at 5
        if (item.includes('mk1')) powerLevel = 5;
        else if (item.includes('mk2')) powerLevel = 6;
        else if (item.includes('mk3')) powerLevel = 7;
        else if (item.includes('mk4')) powerLevel = 8;
        else if (item.includes('turret_02_mk1')) powerLevel = 9;
        else if (item.includes('turret_02_mk2')) powerLevel = 10;
        else if (item.includes('turret_02_mk3')) powerLevel = 11;
        else if (item.includes('turret_02_mk4')) powerLevel = 12;
    } else if (type === 'body') {
        // Body power levels - start at 3
        if (item === 'body_halftrack') powerLevel = 3; // Halftrack starts at 3
        else if (item === 'body_tracks') powerLevel = 4; // Tracks starts at 4
    }

    // Enhanced modern square design with advanced animations
    currentCtx.save();

    // Enhanced animation effects with smooth easing
    const animPhase = time * 1.5 + displayIndex * 0.8;
    const baseHover = isSelected ? 1.0 : 0.4 + Math.sin(animPhase) * 0.2;
    const pulseEffect = isSelected ? 1.06 + Math.sin(time * 5) * 0.03 : 1.0 + Math.sin(time * 2.5 + displayIndex) * 0.012;
    const glowIntensity = isSelected ? 0.9 + Math.sin(time * 4) * 0.3 : baseHover * 0.6;
    const floatOffset = isSelected ? Math.sin(time * 3) * 2 : Math.sin(time * 1.5 + displayIndex) * 1;

    currentCtx.translate(itemX + squareSize/2, itemY + squareSize/2 + floatOffset);
    currentCtx.scale(pulseEffect, pulseEffect);
    currentCtx.translate(-squareSize/2, -squareSize/2);

    // Enhanced multi-layer drop shadow for depth
    if (isSelected) {
        // Multiple shadow layers for selected items
        for (let layer = 0; layer < 3; layer++) {
            const shadowOffset = 4 + layer * 2;
            const shadowAlpha = 0.3 - layer * 0.08;
            currentCtx.shadowColor = `rgba(0, 0, 0, ${shadowAlpha})`;
            currentCtx.shadowBlur = 20 - layer * 5;
            currentCtx.shadowOffsetX = shadowOffset;
            currentCtx.shadowOffsetY = shadowOffset;
            currentCtx.fillStyle = 'rgba(0, 0, 0, 0)';
            currentCtx.fillRect(-1, -1, squareSize + 2, squareSize + 2);
        }
    } else {
        currentCtx.shadowColor = 'rgba(0, 0, 0, 0.4)';
        currentCtx.shadowBlur = canAfford ? 12 : 6;
        currentCtx.shadowOffsetX = 3;
        currentCtx.shadowOffsetY = 3;
    }



    // Use the tank color for ALL items (bodies and weapons inherit tank color)
    const boxColor = color;
    const colorStyle = getColorStyle(boxColor);

    // Enhanced gradient backgrounds with modern effects
    if (isSelected) {
        // Selected item - premium gradient with animated glow
        const selectedGradient = currentCtx.createRadialGradient(
            squareSize/2, squareSize/2, 0,
            squareSize/2, squareSize/2, squareSize * 0.9
        );
        const glowPulse = 0.8 + Math.sin(time * 6) * 0.2;
        selectedGradient.addColorStop(0, `rgba(${Math.min(255, colorStyle.r + 80)}, ${Math.min(255, colorStyle.g + 80)}, ${Math.min(255, colorStyle.b + 80)}, ${0.95 * glowIntensity})`);
        selectedGradient.addColorStop(0.4, `rgba(${Math.min(255, colorStyle.r + 40)}, ${Math.min(255, colorStyle.g + 40)}, ${Math.min(255, colorStyle.b + 40)}, ${0.8 * glowIntensity})`);
        selectedGradient.addColorStop(0.7, `rgba(${colorStyle.r}, ${colorStyle.g}, ${colorStyle.b}, ${0.6 * glowIntensity})`);
        selectedGradient.addColorStop(1, `rgba(${Math.max(0, colorStyle.r - 40)}, ${Math.max(0, colorStyle.g - 40)}, ${Math.max(0, colorStyle.b - 40)}, ${0.4 * glowIntensity})`);

        currentCtx.fillStyle = selectedGradient;
        currentCtx.fillRect(-3, -3, squareSize + 6, squareSize + 6);

        // Enhanced outer glow with animation
        currentCtx.shadowColor = `rgba(${colorStyle.r}, ${colorStyle.g}, ${colorStyle.b}, ${glowPulse})`;
        currentCtx.shadowBlur = 25 + Math.sin(time * 4) * 5;
        currentCtx.fillRect(-1, -1, squareSize + 2, squareSize + 2);
        currentCtx.shadowBlur = 0;

    } else if (canAfford && isOwned) {
        // Owned item - gradient with subtle glow
        const ownedGradient = currentCtx.createLinearGradient(0, 0, squareSize, squareSize);
        ownedGradient.addColorStop(0, `rgba(${colorStyle.r}, ${colorStyle.g}, ${colorStyle.b}, ${0.6 * glowIntensity})`);
        ownedGradient.addColorStop(1, `rgba(${Math.max(0, colorStyle.r - 40)}, ${Math.max(0, colorStyle.g - 40)}, ${Math.max(0, colorStyle.b - 40)}, ${0.4 * glowIntensity})`);

        currentCtx.fillStyle = ownedGradient;
        currentCtx.fillRect(0, 0, squareSize, squareSize);

    } else if (canAfford) {
        // Affordable item - dimmed gradient
        const affordableGradient = currentCtx.createLinearGradient(0, 0, squareSize, squareSize);
        affordableGradient.addColorStop(0, `rgba(${colorStyle.r}, ${colorStyle.g}, ${colorStyle.b}, ${0.4 * glowIntensity})`);
        affordableGradient.addColorStop(1, `rgba(${Math.max(0, colorStyle.r - 60)}, ${Math.max(0, colorStyle.g - 60)}, ${Math.max(0, colorStyle.b - 60)}, ${0.2 * glowIntensity})`);

        currentCtx.fillStyle = affordableGradient;
        currentCtx.fillRect(0, 0, squareSize, squareSize);

    } else {
        // Unaffordable item - very dim with desaturated colors
        const lockedGradient = currentCtx.createLinearGradient(0, 0, squareSize, squareSize);
        const desatR = Math.floor(colorStyle.r * 0.5 + 60);
        const desatG = Math.floor(colorStyle.g * 0.5 + 60);
        const desatB = Math.floor(colorStyle.b * 0.5 + 60);

        lockedGradient.addColorStop(0, `rgba(${desatR}, ${desatG}, ${desatB}, ${0.3 * glowIntensity})`);
        lockedGradient.addColorStop(1, `rgba(${Math.max(0, desatR - 40)}, ${Math.max(0, desatG - 40)}, ${Math.max(0, desatB - 40)}, ${0.15 * glowIntensity})`);

        currentCtx.fillStyle = lockedGradient;
        currentCtx.fillRect(0, 0, squareSize, squareSize);
    }

    // Reset shadow for subsequent elements
    currentCtx.shadowColor = 'transparent';
    currentCtx.shadowBlur = 0;
    currentCtx.shadowOffsetX = 0;
    currentCtx.shadowOffsetY = 0;

    // Enhanced corner accents and frame effects
    if (isSelected) {
        // Simple corner brackets without white glow
        const cornerSize = 12;
        const cornerThickness = 3;
        const colorStyle = getColorStyle(boxColor);

        currentCtx.strokeStyle = colorStyle.textColor;
        currentCtx.lineWidth = cornerThickness;
        currentCtx.lineCap = 'round';

        // Top-left corner
        currentCtx.beginPath();
        currentCtx.moveTo(-3, cornerSize - 3);
        currentCtx.lineTo(-3, -3);
        currentCtx.lineTo(cornerSize - 3, -3);
        currentCtx.stroke();

        // Top-right corner
        currentCtx.beginPath();
        currentCtx.moveTo(squareSize - cornerSize + 3, -3);
        currentCtx.lineTo(squareSize + 3, -3);
        currentCtx.lineTo(squareSize + 3, cornerSize - 3);
        currentCtx.stroke();

        // Bottom-left corner
        currentCtx.beginPath();
        currentCtx.moveTo(-3, squareSize - cornerSize + 3);
        currentCtx.lineTo(-3, squareSize + 3);
        currentCtx.lineTo(cornerSize - 3, squareSize + 3);
        currentCtx.stroke();

        // Bottom-right corner
        currentCtx.beginPath();
        currentCtx.moveTo(squareSize - cornerSize + 3, squareSize + 3);
        currentCtx.lineTo(squareSize + 3, squareSize + 3);
        currentCtx.lineTo(squareSize + 3, squareSize - cornerSize + 3);
        currentCtx.stroke();
    }

    // Draw price value OR stats below the box
    currentCtx.save();

    // For BODY items, show health and armor stats instead of price
    if (type === 'body') {
        // Position on the LEFT SIDE under the box
        currentCtx.translate(20, squareSize + 25);

        // Calculate health and armor based on body type and color tier
        let baseHealth = 100;
        let baseArmor = 100;

        // Adjust base stats based on body type
        if (item === 'body_tracks') {
            baseHealth = 150;
            baseArmor = 150;
        }

        // Color tier multiplier
        const tierMultiplier = {
            'blue': 1,
            'camo': 2,
            'desert': 2.5,
            'purple': 3,
            'red': 3.5
        };

        const multiplier = tierMultiplier[color] || 1;
        const health = Math.floor(baseHealth * multiplier);
        const armor = Math.floor(baseArmor * multiplier);

        // Draw health icon (heart-like) on the left
        currentCtx.strokeStyle = '#4CAF50';
        currentCtx.fillStyle = '#4CAF50';
        currentCtx.lineWidth = 2;
        currentCtx.beginPath();
        currentCtx.arc(0, 0, 5, 0, Math.PI * 2);
        currentCtx.fill();
        currentCtx.stroke();

        // Draw health value (green) next to icon
        currentCtx.fillStyle = '#4CAF50';
        currentCtx.font = 'bold 16px "Courier New", monospace';
        currentCtx.textAlign = 'left';
        currentCtx.textBaseline = 'middle';
        currentCtx.shadowColor = 'rgba(0, 0, 0, 0.8)';
        currentCtx.shadowBlur = 4;
        currentCtx.fillText(health.toString(), 10, 0);

        // Draw armor icon (shield-like) below health
        currentCtx.shadowBlur = 0;
        currentCtx.strokeStyle = '#2196F3';
        currentCtx.fillStyle = '#2196F3';
        currentCtx.beginPath();
        currentCtx.moveTo(-4, 16);
        currentCtx.lineTo(0, 24);
        currentCtx.lineTo(4, 16);
        currentCtx.lineTo(4, 20);
        currentCtx.lineTo(0, 22);
        currentCtx.lineTo(-4, 20);
        currentCtx.closePath();
        currentCtx.fill();
        currentCtx.stroke();

        // Draw armor value (blue) next to icon
        currentCtx.fillStyle = '#2196F3';
        currentCtx.shadowBlur = 4;
        currentCtx.fillText(armor.toString(), 10, 20);
        currentCtx.shadowBlur = 0;

    } else {
        // For weapons and other items, show price with Fortz coin
        currentCtx.translate(squareSize/2, squareSize + 30);

        // Load Fortz coin image if not already loaded
        if (!window.fortzCoinImg) {
            window.fortzCoinImg = new Image();
            window.fortzCoinImg.src = '/images/fortz-coin.png';
        }

        // Draw coin icon if loaded
        const coinSize = 24;
        if (window.fortzCoinImg && window.fortzCoinImg.complete) {
            currentCtx.drawImage(window.fortzCoinImg, -coinSize - 35, -coinSize/2, coinSize, coinSize);
        }

        // Draw price text
        currentCtx.fillStyle = isSelected ? '#FFD700' : (isOwned ? '#4CAF50' : (canAfford ? '#FFD700' : '#666'));
        currentCtx.font = 'bold 20px "Courier New", monospace';
        currentCtx.textAlign = 'left';
        currentCtx.textBaseline = 'middle';
        currentCtx.shadowColor = 'rgba(0, 0, 0, 0.8)';
        currentCtx.shadowBlur = 4;

        if (isOwned) {
            currentCtx.fillText('EQUIPPED', -30, 0);
        } else {
            currentCtx.fillText(price.toLocaleString(), -5, 0);
        }

        currentCtx.shadowBlur = 0;
    }

    currentCtx.restore();

    // Enhanced premium star rating indicator with 3D effects
    currentCtx.save();

    // Determine number of stars based on color tier
    let starCount = 1; // Default for blue
    if (color === 'camo') starCount = 2;
    else if (color === 'desert') starCount = 3;
    else if (color === 'purple') starCount = 4;
    else if (color === 'red') starCount = 5;

    // Premium star badge with enhanced dimensions
    const starSize = 12; // Larger stars
    const starSpacing = 16; // More space between stars
    const badgeWidth = Math.max(60, starCount * starSpacing + 20); // Much wider badge
    const badgeHeight = 32; // Taller badge
    const badgeX = squareSize - badgeWidth - 8;
    const badgeY = 8;
    const badgePulse = isSelected ? 1.08 + Math.sin(time * 6) * 0.04 : 1.0 + Math.sin(time * 2 + displayIndex) * 0.015;

    currentCtx.translate(badgeX + badgeWidth/2, badgeY + badgeHeight/2);
    currentCtx.scale(badgePulse, badgePulse);
    currentCtx.translate(-badgeWidth/2, -badgeHeight/2);

    // Multi-layer badge background with premium gradient
    const badgeGradient = currentCtx.createRadialGradient(
        badgeWidth/2, badgeHeight/2, 0,
        badgeWidth/2, badgeHeight/2, Math.max(badgeWidth, badgeHeight)/2
    );
    badgeGradient.addColorStop(0, 'rgba(255, 248, 220, 0.95)'); // Cream center
    badgeGradient.addColorStop(0.3, 'rgba(255, 215, 0, 0.9)');   // Gold
    badgeGradient.addColorStop(0.7, 'rgba(255, 165, 0, 0.8)');   // Orange
    badgeGradient.addColorStop(1, 'rgba(184, 134, 11, 0.7)');    // Dark gold

    // Badge shadow for depth
    currentCtx.shadowColor = 'rgba(0, 0, 0, 0.4)';
    currentCtx.shadowBlur = 8;
    currentCtx.shadowOffsetX = 2;
    currentCtx.shadowOffsetY = 2;
    currentCtx.fillStyle = badgeGradient;
    currentCtx.fillRect(0, 0, badgeWidth, badgeHeight);
    currentCtx.shadowBlur = 0;
    currentCtx.shadowOffsetX = 0;
    currentCtx.shadowOffsetY = 0;

    // Premium metallic border with multiple layers
    currentCtx.strokeStyle = 'rgba(255, 215, 0, 1.0)';
    currentCtx.lineWidth = 2;
    currentCtx.strokeRect(1, 1, badgeWidth - 2, badgeHeight - 2);

    currentCtx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    currentCtx.lineWidth = 1;
    currentCtx.strokeRect(2, 2, badgeWidth - 4, badgeHeight - 4);

    // Inner highlight for premium look
    const innerGradient = currentCtx.createLinearGradient(0, 0, 0, badgeHeight);
    innerGradient.addColorStop(0, 'rgba(255, 235, 59, 0.3)');
    innerGradient.addColorStop(0.5, 'rgba(255, 215, 0, 0.1)');
    innerGradient.addColorStop(1, 'rgba(255, 215, 0, 0)');
    currentCtx.fillStyle = innerGradient;
    currentCtx.fillRect(3, 3, badgeWidth - 6, badgeHeight/2);

    // Calculate star positioning for perfect centering
    const totalStarsWidth = (starCount - 1) * starSpacing + starSize * 2;
    const startX = (badgeWidth - totalStarsWidth) / 2 + starSize;

    // Draw premium stars with 3D effects
    for (let i = 0; i < starCount; i++) {
        const starX = startX + i * starSpacing;
        const starY = badgeHeight / 2;
        const starAnimOffset = time * 0.003 + i * 0.8;
        const starTwinkle = 0.9 + Math.sin(starAnimOffset) * 0.1;
        const starRotation = Math.sin(time * 0.001 + i * 1.2) * 0.1;

        currentCtx.save();
        currentCtx.translate(starX, starY);
        currentCtx.rotate(starRotation);
        currentCtx.scale(starTwinkle, starTwinkle);

        // Star shadow for 3D depth
        currentCtx.shadowColor = 'rgba(0, 0, 0, 0.5)';
        currentCtx.shadowBlur = 4;
        currentCtx.shadowOffsetX = 1;
        currentCtx.shadowOffsetY = 1;

        // Draw premium 3D star with gradient
        const starGradient = currentCtx.createRadialGradient(
            -starSize * 0.3, -starSize * 0.3, 0,
            0, 0, starSize
        );
        starGradient.addColorStop(0, 'rgba(255, 248, 220, 0.95)'); // Cream center
        starGradient.addColorStop(0.4, 'rgba(255, 215, 0, 0.9)');  // Gold
        starGradient.addColorStop(0.7, 'rgba(255, 165, 0, 0.8)');  // Orange
        starGradient.addColorStop(1, 'rgba(218, 165, 32, 0.8)');   // Dark gold edge

        currentCtx.fillStyle = starGradient;

        // Draw enhanced 5-pointed star
        currentCtx.beginPath();
        const spikes = 5;
        const outerRadius = starSize;
        const innerRadius = starSize * 0.45; // Better proportions

        for (let j = 0; j < spikes * 2; j++) {
            const angle = (j * Math.PI) / spikes - Math.PI / 2;
            const radius = j % 2 === 0 ? outerRadius : innerRadius;
            const x = Math.cos(angle) * radius;
            const y = Math.sin(angle) * radius;
            if (j === 0) {
                currentCtx.moveTo(x, y);
            } else {
                currentCtx.lineTo(x, y);
            }
        }
        currentCtx.closePath();
        currentCtx.fill();

        // Reset shadow
        currentCtx.shadowBlur = 0;
        currentCtx.shadowOffsetX = 0;
        currentCtx.shadowOffsetY = 0;

        // Premium star outline
        currentCtx.strokeStyle = 'rgba(255, 215, 0, 0.9)';
        currentCtx.lineWidth = 1.5;
        currentCtx.stroke();

        currentCtx.restore();
    }

    // Add premium badge glow effect
    currentCtx.shadowColor = 'rgba(255, 215, 0, 0.6)';
    currentCtx.shadowBlur = isSelected ? 12 + Math.sin(time * 4) * 3 : 6;
    currentCtx.strokeStyle = 'rgba(255, 215, 0, 0.8)';
    currentCtx.lineWidth = isSelected ? 2 : 1;
    currentCtx.strokeRect(0, 0, badgeWidth, badgeHeight);
    currentCtx.shadowBlur = 0;

    currentCtx.restore();

    // Draw tank preview - perfectly centered in the box
    currentCtx.save();
    // Center the tank object perfectly in the box, accounting for text space below
    const finalPreviewSize = Math.min(previewSize, squareSize * 0.7); // Larger preview size for better visibility
    const centerX = squareSize / 2;
    const centerY = squareSize / 2 - 20; // Better vertical centering with small offset for text space
    drawAnimatedTankPreview(centerX, centerY, finalPreviewSize, type, item, color, displayIndex, currentCtx);
    currentCtx.restore();

    currentCtx.restore();

    // Store click area for this item
    if (!window.shopClickAreas) window.shopClickAreas = {};
    const clickKey = `${type}_${item}_${globalIndex || displayIndex}`;
    window.shopClickAreas[clickKey] = {
        x: itemX, y: itemY, width: squareSize, height: squareSize + 50, // Adjusted height for smaller boxes
        type: type, item: item, color: color, price: price, isOwned: isOwned, canAfford: canAfford
    };
}

// Draw animated tank preview - now shows tank body only OR weapon only
function drawAnimatedTankPreview(x, y, size, type, item, colorOrIndex, indexOrCtx, currentCtx) {
    if (!imagesLoaded) return;

    // Handle different parameter combinations
    let color, index, ctx;
    if (typeof colorOrIndex === 'string') {
        // New signature: (x, y, size, type, item, color, index, currentCtx)
        color = colorOrIndex;
        index = indexOrCtx || 0;
        ctx = currentCtx || window.ctx;
    } else {
        // Old signature: (x, y, size, type, item, index, currentCtx)
        index = colorOrIndex || 0;
        ctx = indexOrCtx || window.ctx;
        color = gameState.selectedTank.color;
    }

    // Use global ctx if not provided (for backward compatibility)
    if (!ctx) ctx = window.ctx;

    // Create animation time based on index for staggered animations
    const time = Date.now() + (index * 800); // More staggered animations
    const rotationSpeed = 0.0003; // Slower, more elegant rotation
    const rotation = (time * rotationSpeed) % (Math.PI * 2);

    // Get preview tank configuration
    let previewTank = { ...gameState.selectedTank };
    if (type === 'color') {
        previewTank.color = item;
    } else if (type === 'body') {
        previewTank.body = item;
        previewTank.color = color; // Use the provided color
    } else if (type === 'weapon') {
        previewTank.weapon = item;
        previewTank.color = color; // Use the provided color
    }

    const { tankImg, weaponImg } = getCurrentTankImages(previewTank);

    ctx.save();
    ctx.translate(x, y); // Use the provided x,y as the center point

    // Add subtle pulsing effect for selected items
    const isSelected = (type === 'body' && gameState.selectedTank.body === item && gameState.selectedTank.color === color) ||
                      (type === 'weapon' && gameState.selectedTank.weapon === item && gameState.selectedTank.color === color) ||
                      (type === 'color' && gameState.selectedTank.color === item);
    if (isSelected) {
        const pulse = 1 + Math.sin(time * 0.002) * 0.05; // More subtle, slower pulse
        ctx.scale(pulse, pulse);
    }

    if (type === 'weapon') {
        // Show ONLY weapon for weapon category
        if (!weaponImg || !weaponImg.complete) {
            ctx.restore();
            return;
        }

        ctx.rotate(rotation);
        const weaponScale = size / Math.max(weaponImg.width, weaponImg.height) * 0.9; // Much bigger weapons
        ctx.drawImage(
            weaponImg,
            -weaponImg.width * weaponScale / 2,
            -weaponImg.height * weaponScale / 2,
            weaponImg.width * weaponScale,
            weaponImg.height * weaponScale
        );
    } else {
        // Show ONLY tank body for color and body categories (no weapon)
        if (!tankImg || !tankImg.complete) {
            ctx.restore();
            return;
        }

        ctx.rotate(rotation);
        const tankScale = size / Math.max(tankImg.width, tankImg.height) * 0.9; // Much bigger tank bodies
        ctx.drawImage(
            tankImg,
            -tankImg.width * tankScale / 2,
            -tankImg.height * tankScale / 2,
            tankImg.width * tankScale,
            tankImg.height * tankScale
        );
    }

    ctx.restore();
}

function handleShopClick(e) {
    if (!window.shopClickAreas) return;

    // Determine which canvas we're clicking on
    let targetCanvas = canvas;
    if (gameState.isInLobby) {
        const lobbyCanvas = document.getElementById('lobbyBackground');
        if (lobbyCanvas) {
            targetCanvas = lobbyCanvas;
        }
    }

    const rect = targetCanvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    // Check for leave icon click
    if (window.shopClickAreas['leave_icon'] &&
        clickX >= window.shopClickAreas['leave_icon'].x && clickX <= window.shopClickAreas['leave_icon'].x + window.shopClickAreas['leave_icon'].width &&
        clickY >= window.shopClickAreas['leave_icon'].y && clickY <= window.shopClickAreas['leave_icon'].y + window.shopClickAreas['leave_icon'].height) {

        if (window.shopClickAreas['leave_icon'].action === 'leave_lobby') {
            returnToLobby();
            return;
        } else if (window.shopClickAreas['leave_icon'].action === 'close_shop') {
            // Close shop and return to lobby view
            gameState.showShop = false;

            // Remove shop-open class from shop button
            const shopButton = document.getElementById('shopButton');
            if (shopButton) {
                shopButton.classList.remove('shop-open');
            }

            // Show game buttons when shop is closed
            const gameButtons = document.getElementById('gameButtons');
            if (gameButtons) gameButtons.style.display = 'flex';

            // Show Play and Battle Royal buttons when shop is closed
            const bottomRightContainer = document.querySelector('.bottom-right-container');
            if (bottomRightContainer) bottomRightContainer.style.display = 'block';

            // Remove scroll buttons
            const buttonContainer = document.getElementById('shopScrollButtons');
            if (buttonContainer) buttonContainer.remove();

            // Stop lobby shop rendering
            stopLobbyShopRendering();
            return;
        }
    }

    // Arrow clicks are now handled by HTML buttons, so we removed this section

    // Check all other click areas
    for (const [key, area] of Object.entries(window.shopClickAreas)) {
        if (key === 'leave_icon') continue; // Skip leave icon, already handled

        if (clickX >= area.x && clickX <= area.x + area.width &&
            clickY >= area.y && clickY <= area.y + area.height) {

            if (area.isOwned) {
                // Equip the item and color
                gameState.selectedTank[area.type] = area.item;
                gameState.selectedTank.color = area.color;
                console.log(`Equipped ${area.color} ${area.item}`);
            } else if (area.canAfford && gameState.fortzCurrency >= area.price) {
                // Purchase the item with proper validation
                let totalCost = area.price;

                // If we don't own this color yet, add color cost
                if (area.color !== 'blue' && !gameState.ownedItems.color.includes(area.color)) {
                    totalCost += TANK_CONFIG.prices.colors[area.color];
                }

                if (gameState.fortzCurrency >= totalCost) {
                    gameState.fortzCurrency -= totalCost;
                    gameState.selectedTank[area.type] = area.item;
                    gameState.selectedTank.color = area.color;

                    // Mark as owned
                    if (!gameState.ownedItems) {
                        gameState.ownedItems = {
                            color: ['blue'],
                            body: ['body_halftrack'],
                            weapon: ['turret_01_mk1']
                        };
                    }

                    // Mark item as owned
                    if (!gameState.ownedItems[area.type].includes(area.item)) {
                        gameState.ownedItems[area.type].push(area.item);
                    }

                    // Mark color as owned
                    if (!gameState.ownedItems.color.includes(area.color)) {
                        gameState.ownedItems.color.push(area.color);
                    }

                    console.log(`Purchased and equipped ${area.color} ${area.item} for ${totalCost} Fortz`);
                    updateFortzDisplay();
                } else {
                    console.log(`Cannot afford ${area.color} ${area.item} (${totalCost} Fortz total)`);
                }
            } else {
                console.log(`Cannot afford ${area.color} ${area.item} (${area.price} Fortz)`);
            }
            break; // Exit loop after handling the click
        }
    }
}

function updatePlayerStats(data) {
    const player = gameState.players[gameState.playerId];
    let currentScore = 0;
    let currentLevel = 1;

    // Always update from current player data first
    if (player) {
        currentScore = player.score || 0;
        currentLevel = player.level || 1;
        document.getElementById('scoreValue').textContent = currentScore.toLocaleString();
        document.getElementById('levelValue').textContent = currentLevel;
    }

    // If we have new data from server, update everything
    if (data) {
        currentScore = data.score || currentScore;
        currentLevel = data.level || currentLevel;

        // Update UI immediately
        document.getElementById('scoreValue').textContent = currentScore.toLocaleString();
        document.getElementById('levelValue').textContent = currentLevel;

        // Update the player object in game state immediately
        if (gameState.players[gameState.playerId]) {
            gameState.players[gameState.playerId].score = currentScore;
            gameState.players[gameState.playerId].level = currentLevel;
            if (data.exp !== undefined) gameState.players[gameState.playerId].exp = data.exp;
            if (data.kills) gameState.players[gameState.playerId].kills = data.kills;
        }
    }

    // Update progress calculation
    const currentLevelThreshold = (currentLevel - 1) * 1000;
    const progressInCurrentLevel = currentScore - currentLevelThreshold;

    // Update level progress bar (for hidden stats compatibility)
    const progressPercentage = (progressInCurrentLevel / 1000) * 100;
    const progressBar = document.getElementById('levelProgress');
    if (progressBar) {
        progressBar.style.width = Math.min(100, Math.max(0, progressPercentage)) + '%';
    }

    // Update top center score progress bar
    const scoreProgressBar = document.getElementById('scoreProgress');
    const scoreProgressText = document.getElementById('scoreProgressText');
    if (scoreProgressBar && scoreProgressText) {
        scoreProgressBar.style.width = Math.min(100, Math.max(0, progressPercentage)) + '%';
        scoreProgressText.textContent = `Level ${currentLevel}`;
    }
}

function returnToLobby() {
    // Set lobby state first to prevent reconnection attempts
    gameState.isInLobby = true;
    gameState.isConnected = false;

    // Disconnect from current game
    if (socket) {
        socket.close();
        socket = null;
    }

    // Close lobby socket too if it exists
    if (lobbySocket) {
        lobbySocket.close();
        lobbySocket = null;
    }

    // Reset game state
    gameState.playerId = null;
    gameState.players = {};
    gameState.shapes = [];
    gameState.walls = [];
    gameState.bullets = [];
    gameState.shapeSpawnTimers = {}; // Clear shape respawn timers

    // Hide game elements and show lobby
    document.getElementById('gameCanvas').classList.add('hidden');
    document.getElementById('ui').classList.add('hidden');
    document.getElementById('scoreProgressContainer').classList.add('hidden');
    document.getElementById('centerBottomBoxes').classList.add('hidden');
    document.getElementById('lobbyScreen').classList.remove('hidden');
    document.getElementById('lobbyScreen').style.animation = 'fadeIn 0.5s ease-out';

    // Cancel animation loop
    if (animationId) {
        cancelAnimationFrame(animationId);
        animationId = null;
    }

    // Restart lobby background
    initializeLobbyBackground();
}

// Lobby background with live game preview
let lobbySocket = null;
let lobbyMapData = {
    walls: [],
    shapes: [],
    players: [],
    bullets: [],
    gameWidth: 4500,
    gameHeight: 4500
};

function initializeLobbyBackground() {
    const canvas = document.getElementById('lobbyBackground');
    if (!canvas) {
        console.warn('Lobby background canvas not found');
        return;
    }
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    // Connect to server to get live map data
    connectLobbyToServer();

    let time = 0;
    let cameraX = 0;
    let cameraY = 0;
    let targetCameraX = 0;
    let targetCameraY = 0;

    function drawBackground() {
        if (gameState.isInLobby) {
            // Clear with dark background
            ctx.fillStyle = '#1a1a2e';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            // Auto-pan camera around the map
            const panSpeed = 0.3;
            const panRadius = Math.min(lobbyMapData.gameWidth, lobbyMapData.gameHeight) * 0.3;
            targetCameraX = (lobbyMapData.gameWidth / 2) + Math.sin(time * 0.0003) * panRadius - canvas.width / 2;
            targetCameraY = (lobbyMapData.gameHeight / 2) + Math.cos(time * 0.0002) * panRadius - canvas.height / 2;

            // Smooth camera movement
            cameraX += (targetCameraX - cameraX) * 0.02;
            cameraY += (targetCameraY - cameraY) * 0.02;

            ctx.save();
            ctx.translate(-cameraX, -cameraY);

            // Draw grid
            drawLobbyGrid(ctx, cameraX, cameraY, canvas.width, canvas.height);

            // Draw walls with hexagon shapes (same as in game)
            lobbyMapData.walls.forEach((wall, index) => {
                ctx.save();

                // Calculate wall center and hexagon size
                const centerX = wall.x + wall.width / 2;
                const centerY = wall.y + wall.height / 2;
                const hexagonSize = Math.min(wall.width, wall.height) / 2;

                // Draw shadow hexagon
                ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
                ctx.beginPath();
                for (let i = 0; i < 6; i++) {
                    const angle = (Math.PI / 3) * i - Math.PI / 6;
                    const x = centerX + 4 + hexagonSize * Math.cos(angle);
                    const y = centerY + 4 + hexagonSize * Math.sin(angle);
                    if (i === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                }
                ctx.closePath();
                ctx.fill();

                // Red gradient with animated pulse
                const pulse = Math.sin(time * 0.0015 + index * 0.3) * 0.1 + 0.9;
                const wallGradient = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, hexagonSize);
                wallGradient.addColorStop(0, `rgba(255, 100, 100, ${pulse})`);
                wallGradient.addColorStop(0.3, `rgba(220, 50, 50, ${pulse})`);
                wallGradient.addColorStop(0.6, `rgba(180, 20, 20, ${pulse})`);
                wallGradient.addColorStop(1, `rgba(100, 5, 5, ${pulse})`);

                ctx.fillStyle = wallGradient;
                ctx.beginPath();
                for (let i = 0; i < 6; i++) {
                    const angle = (Math.PI / 3) * i - Math.PI / 6;
                    const x = centerX + hexagonSize * Math.cos(angle);
                    const y = centerY + hexagonSize * Math.sin(angle);
                    if (i === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                }
                ctx.closePath();
                ctx.fill();

                // Glowing red border
                ctx.strokeStyle = '#ff6666';
                ctx.lineWidth = 3;
                ctx.shadowColor = '#ff0000';
                ctx.shadowBlur = 15 + Math.sin(time * 0.002 + index) * 5;
                ctx.beginPath();
                for (let i = 0; i < 6; i++) {
                    const angle = (Math.PI / 3) * i - Math.PI / 6;
                    const x = centerX + hexagonSize * Math.cos(angle);
                    const y = centerY + hexagonSize * Math.sin(angle);
                    if (i === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                }
                ctx.closePath();
                ctx.stroke();

                // Inner red highlight
                ctx.shadowBlur = 0;
                ctx.strokeStyle = '#ffaaaa';
                ctx.lineWidth = 1;
                ctx.beginPath();
                for (let i = 0; i < 6; i++) {
                    const angle = (Math.PI / 3) * i - Math.PI / 6;
                    const x = centerX + (hexagonSize - 2) * Math.cos(angle);
                    const y = centerY + (hexagonSize - 2) * Math.sin(angle);
                    if (i === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                }
                ctx.closePath();
                ctx.stroke();

                // Energy pattern effect
                ctx.strokeStyle = '#ff0000';
                ctx.lineWidth = 2;
                ctx.setLineDash([8, 8]);
                ctx.beginPath();
                for (let i = 0; i < 6; i++) {
                    const angle = (Math.PI / 3) * i - Math.PI / 6;
                    const x = centerX + (hexagonSize - 1) * Math.cos(angle);
                    const y = centerY + (hexagonSize - 1) * Math.sin(angle);
                    if (i === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                }
                ctx.closePath();
                ctx.stroke();
                ctx.setLineDash([]);

                ctx.restore();
            });

            ctx.shadowBlur = 0;
            ctx.shadowColor = 'transparent';

            // Draw shapes with enhanced animations
            lobbyMapData.shapes.forEach((shape, index) => {
                const pulse = Math.sin(time * 0.002 + index * 0.5) * 0.15 + 1;
                const rotation = time * 0.001 + index;

                ctx.save();
                ctx.translate(shape.x, shape.y);
                ctx.rotate(rotation);
                ctx.scale(pulse, pulse);

                // Glow effect
                ctx.shadowColor = shape.color;
                ctx.shadowBlur = 15 + Math.sin(time * 0.003 + index) * 5;

                ctx.fillStyle = shape.color;
                ctx.strokeStyle = '#fff';
                ctx.lineWidth = 2;

                if (shape.type === 'CIRCLE') {
                    ctx.beginPath();
                    ctx.arc(0, 0, shape.size / 2, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();
                } else if (shape.type === 'TRIANGLE') {
                    ctx.beginPath();
                    ctx.moveTo(0, -shape.size / 2);
                    ctx.lineTo(-shape.size / 2, shape.size / 2);
                    ctx.lineTo(shape.size / 2, shape.size / 2);
                    ctx.closePath();
                    ctx.fill();
                    ctx.stroke();
                } else if (shape.type === 'STAR') {
                    drawStar(ctx, 0, 0, shape.size / 2);
                    ctx.fill();
                    ctx.stroke();
                } else if (shape.type === 'DIAMOND') {
                    drawDiamond(ctx, 0, 0, shape.size / 2);
                    ctx.fill();
                    ctx.stroke();
                } else if (shape.type === 'PENTAGON') {
                    // Draw pentagon with a dark blue color
                    const darkBlue = '#1E90FF'; // Dodger blue
                    ctx.fillStyle = darkBlue;
                    ctx.strokeStyle = '#fff';
                    ctx.lineWidth = 2;

                    // Draw pentagon manually for lobby
                    const radius = shape.size / 2;
                    const numSides = 5;
                    ctx.beginPath();
                    for (let i = 0; i < numSides; i++) {
                        const angle = (Math.PI * 2 * i) / numSides - Math.PI / 2;
                        const x = Math.cos(angle) * radius;
                        const y = Math.sin(angle) * radius;
                        if (i === 0) {
                            ctx.moveTo(x, y);
                        } else {
                            ctx.lineTo(x, y);
                        }
                    }
                    ctx.closePath();
                    ctx.fill();
                    ctx.stroke();
                }

                ctx.restore();
            });

            // Draw live players (tanks)
            if (imagesLoaded && lobbyMapData.players && Array.isArray(lobbyMapData.players)) {
                lobbyMapData.players.forEach(player => {
                    if (!player || !player.selectedTank || typeof player.x !== 'number' || typeof player.y !== 'number') return;

                    ctx.save();
                    ctx.translate(player.x, player.y);

                    // Use rotation with fallback to 0
                    const rotation = typeof player.rotation === 'number' ? player.rotation : 0;
                    const weaponRotation = typeof player.weaponRotation === 'number' ? player.weaponRotation : 0;
                    ctx.rotate(rotation);

                    // Get player's tank images
                    const { tankImg, weaponImg } = getCurrentTankImages(player.selectedTank);

                    // Draw tank body
                    const tankSize = 40;
                    if (tankImg && tankImg.complete) {
                        ctx.drawImage(tankImg, -tankSize/2, -tankSize/2, tankSize, tankSize);
                    }

                    // Draw weapon
                    if (weaponImg && weaponImg.complete) {
                        ctx.rotate(weaponRotation - rotation);
                        ctx.drawImage(weaponImg, -tankSize/2, -tankSize/2, tankSize, tankSize);
                    }

                    ctx.restore();

                    // Draw player name above tank
                    if (player.name) {
                        ctx.save();
                        ctx.fillStyle = '#fff';
                        ctx.strokeStyle = '#000';
                        ctx.lineWidth = 3;
                        ctx.font = 'bold 12px Arial';
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'bottom';
                        ctx.strokeText(player.name, player.x, player.y - 25);
                        ctx.fillText(player.name, player.x, player.y - 25);
                        ctx.restore();
                    }
                });
            }

            // Draw live bullets
            if (lobbyMapData.bullets && Array.isArray(lobbyMapData.bullets)) {
                ctx.fillStyle = '#ff0';
                ctx.shadowColor = '#ff0';
                ctx.shadowBlur = 10;
                lobbyMapData.bullets.forEach(bullet => {
                if (!bullet) return;
                ctx.beginPath();
                    ctx.arc(bullet.x, bullet.y, 4, 0, Math.PI * 2);
                    ctx.fill();
                });
                ctx.shadowBlur = 0;
            }

            ctx.restore();

            // Add subtle overlay
            ctx.fillStyle = 'rgba(26, 42, 65, 0.1)';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            time++;
            requestAnimationFrame(drawBackground);
        }
    }

    drawBackground();
}

function drawLobbyGrid(ctx, cameraX, cameraY, canvasWidth, canvasHeight) {
    const hexSize = 40;
    const hexWidth = hexSize * Math.sqrt(3); // Correct horizontal spacing
    const hexHeight = hexSize * 2;
    const vertSpacing = hexHeight * 0.75; // Vertical spacing for perfect fit

    const worldSize = 4500;
    const viewLeft = cameraX;
    const viewRight = cameraX + canvasWidth;
    const viewTop = cameraY;
    const viewBottom = cameraY + canvasHeight;

    ctx.strokeStyle = 'rgba(0, 247, 255, 0.12)';
    ctx.lineWidth = 1.5;

    // Calculate starting points to ensure perfect grid alignment
    const startRow = Math.floor(viewTop / vertSpacing);
    const endRow = Math.ceil(viewBottom / vertSpacing);
    const startCol = Math.floor(viewLeft / hexWidth);
    const endCol = Math.ceil(viewRight / hexWidth);

    // Draw hexagons in perfect grid pattern
    for (let row = startRow; row <= endRow; row++) {
        for (let col = startCol; col <= endCol; col++) {
            const y = row * vertSpacing;
            const offsetX = (row % 2 === 0) ? 0 : hexWidth / 2;
            const x = col * hexWidth + offsetX;

            // Only draw if in bounds
            if (x >= -hexSize && x <= worldSize + hexSize &&
                y >= -hexSize && y <= worldSize + hexSize) {
                drawHexagonShape(ctx, x, y, hexSize);
            }
        }
    }
}

function connectLobbyToServer() {
    if (lobbySocket) return;

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws`;

    lobbySocket = new WebSocket(wsUrl);

    lobbySocket.onopen = () => {
        console.log('Lobby connected to server for map preview');
    };

    lobbySocket.onmessage = (event) => {
        try {
            const data = JSON.parse(event.data);
            if (data.type === 'gameState') {
                lobbyMapData.walls = data.walls || [];
                lobbyMapData.shapes = data.shapes || [];
                // Convert players object to array
                lobbyMapData.players = data.players ? Object.values(data.players) : [];
                // Convert bullets object to array if needed
                lobbyMapData.bullets = data.bullets ? (Array.isArray(data.bullets) ? data.bullets : Object.values(data.bullets)) : [];
                lobbyMapData.gameWidth = data.gameWidth || 4500;
                lobbyMapData.gameHeight = data.gameHeight || 4500;
            } else if (data.type === 'shapeSpawned') {
                lobbyMapData.shapes.push(data.shape);
            } else if (data.type === 'shapeDestroyed') {
                lobbyMapData.shapes = lobbyMapData.shapes.filter(s => s.id !== data.shapeId);
            }
        } catch (error) {
            console.error('Error parsing lobby message:', error);
        }
    };

    lobbySocket.onclose = () => {
        lobbySocket = null;
        // Only reconnect if we're still in lobby
        if (gameState.isInLobby) {
            setTimeout(connectLobbyToServer, 3000);
        }
    };
}

// Fix missing openFeature function for HTML buttons (define IMMEDIATELY at top level)
window.openFeature = function(feature) {
    console.log(`Opening feature: ${feature}`);
    if (feature === 'shop') {
        // Only allow shop to open in lobby, not during gameplay
        if (typeof gameState !== 'undefined' && gameState.isInLobby) {
            gameState.showShop = !gameState.showShop;

            // Update shop button appearance
            const shopButton = document.getElementById('shopButton');
            if (shopButton) {
                if (gameState.showShop) {
                    shopButton.classList.add('shop-open');
                } else {
                    shopButton.classList.remove('shop-open');
                }
            }

            if (gameState.showShop) {
                // Clear any existing click areas when opening shop
                window.shopClickAreas = {};

                // Initialize smooth scrolling system
                if (!window.shopRowScrollOffsets) {
                    window.shopRowScrollOffsets = {};
                }
                if (!window.shopTargetScrollOffsets) {
                    window.shopTargetScrollOffsets = {};
                }

                // Initialize scroll positions for all colors
                const colorOrder = ['blue', 'camo', 'desert', 'purple', 'red'];
                colorOrder.forEach(color => {
                    if (!window.shopRowScrollOffsets[color]) {
                        window.shopRowScrollOffsets[color] = 0;
                    }
                    if (!window.shopTargetScrollOffsets[color]) {
                        window.shopTargetScrollOffsets[color] = 0;
                    }
                });

                // Add shop-open class to shop button for yellow styling
                const shopButton = document.getElementById('shopButton');
                if (shopButton) {
                    shopButton.classList.add('shop-open');
                }

                // Hide game buttons when shop is open
                const gameButtons = document.getElementById('gameButtons');
                if (gameButtons) gameButtons.style.display = 'none';
                // Hide Play and Battle Royal buttons when shop is open
                const bottomRightContainer = document.querySelector('.bottom-right-container');
                if (bottomRightContainer) bottomRightContainer.style.display = 'none';
                // Start lobby shop rendering
                startLobbyShopRendering();
            } else {
                // Remove shop-open class from shop button
                const shopButton = document.getElementById('shopButton');
                if (shopButton) {
                    shopButton.classList.remove('shop-open');
                }

                // Show game buttons when shop is closed
                const gameButtons = document.getElementById('gameButtons');
                if (gameButtons) gameButtons.style.display = 'flex';
                // Show Play and Battle Royal buttons when shop is closed
                const bottomRightContainer = document.querySelector('.bottom-right-container');
                if (bottomRightContainer) bottomRightContainer.style.display = 'block';
                // Remove scroll buttons
                const buttonContainer = document.getElementById('shopScrollButtons');
                if (buttonContainer) buttonContainer.remove();
                // Stop lobby shop rendering
                stopLobbyShopRendering();
            }
        } else {
            console.log('Shop can only be opened in the lobby!');
        }
    } else if (feature === 'armor' || feature === 'upgrades') {
        console.log(`${feature} functionality coming soon!`);
    } else if (feature === 'create-map' || feature === 'locker' || feature === 'settings') {
        console.log(`${feature} functionality coming soon!`);
    }
};

// Fix missing closeShop function (define IMMEDIATELY at top level)
window.closeShop = function() {
    if (typeof gameState !== 'undefined') {
        gameState.showShop = false;
        window.shopClickAreas = {};

        // Update shop button appearance
        const shopButton = document.getElementById('shopButton');
        if (shopButton) {
            shopButton.classList.remove('shop-open');
        }

        // Show game buttons when shop is closed
        const gameButtons = document.getElementById('gameButtons');
        if (gameButtons) gameButtons.style.display = 'flex';
    }
};

// Lobby shop rendering system
let lobbyShopAnimationId = null;

function startLobbyShopRendering() {
    if (lobbyShopAnimationId) return; // Already running

    const canvas = document.getElementById('lobbyBackground');
    if (!canvas) return;

    const ctx = canvas.getContext('2d');

    function renderLobbyShop() {
        if (gameState.isInLobby && gameState.showShop) {
            // Initialize scroll systems if needed
            if (!window.shopRowScrollOffsets) window.shopRowScrollOffsets = {};
            if (!window.shopTargetScrollOffsets) window.shopTargetScrollOffsets = {};
            if (!window.shopScrollOffsetY) window.shopScrollOffsetY = 0;
            if (!window.shopTargetScrollOffsetY) window.shopTargetScrollOffsetY = 0;

            // Smooth scroll interpolation for all rows
            const colorOrder = ['blue', 'camo', 'desert', 'purple', 'red'];
            colorOrder.forEach(color => {
                // Initialize if not exists
                if (typeof window.shopRowScrollOffsets[color] === 'undefined') {
                    window.shopRowScrollOffsets[color] = 0;
                }
                if (typeof window.shopTargetScrollOffsets[color] === 'undefined') {
                    window.shopTargetScrollOffsets[color] = 0;
                }

                const current = window.shopRowScrollOffsets[color];
                const target = window.shopTargetScrollOffsets[color];
                const diff = target - current;

                // Smooth lerp with higher precision
                if (Math.abs(diff) > 0.5) {
                    window.shopRowScrollOffsets[color] = current + diff * 0.15;
                } else {
                    window.shopRowScrollOffsets[color] = target;
                }
            });

            // Smooth vertical scrolling
            const verticalDiff = window.shopTargetScrollOffsetY - window.shopScrollOffsetY;
            if (Math.abs(verticalDiff) > 0.5) {
                window.shopScrollOffsetY += verticalDiff * 0.15;
            } else {
                window.shopScrollOffsetY = window.shopTargetScrollOffsetY;
            }

            // Save the current canvas state
            ctx.save();

            // Draw shop on top of the lobby background
            drawShop();

            ctx.restore();

            lobbyShopAnimationId = requestAnimationFrame(renderLobbyShop);
        } else {
            lobbyShopAnimationId = null;
        }
    }

    renderLobbyShop();
}

function stopLobbyShopRendering() {
    if (lobbyShopAnimationId) {
        cancelAnimationFrame(lobbyShopAnimationId);
        lobbyShopAnimationId = null;
    }

    // Remove shop button yellow styling and show game buttons
    const shopButton = document.getElementById('shopButton');
    if (shopButton) {
        shopButton.classList.remove('shop-open');
    }

    // Show game buttons when shop is closed
    const gameButtons = document.getElementById('gameButtons');
    if (gameButtons) gameButtons.style.display = 'flex';

    // Remove scroll buttons
    const buttonContainer = document.getElementById('shopScrollButtons');
    if (buttonContainer) {
        buttonContainer.remove();
    }

    // Clear the lobby background canvas to remove shop overlay
    const canvas = document.getElementById('lobbyBackground');
    if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        // Redraw the lobby background if needed
        if (gameState.isInLobby) {
            initializeLobbyBackground(); // This should redraw the lobby
        }
    }
}

// Add lobby shop click handler
function setupLobbyShopHandler() {
    const lobbyCanvas = document.getElementById('lobbyBackground');
    if (!lobbyCanvas) return;

    lobbyCanvas.addEventListener('mousedown', (e) => {
        if (e.button === 0 && gameState.isInLobby && gameState.showShop) {
            e.preventDefault();
            handleShopClick(e);
        }
    });

    // Add scroll support for shop (vertical and horizontal per row)
    lobbyCanvas.addEventListener('wheel', (e) => {
        if (gameState.isInLobby && gameState.showShop) {
            e.preventDefault();
            const scrollSpeed = 60;

            // Initialize all scroll systems properly
            if (!window.shopScrollOffsetY) window.shopScrollOffsetY = 0;
            if (!window.shopTargetScrollOffsetY) window.shopTargetScrollOffsetY = 0;
            if (!window.shopRowScrollOffsets) window.shopRowScrollOffsets = {};
            if (!window.shopTargetScrollOffsets) window.shopTargetScrollOffsets = {};
            if (!window.shopRowAreas) window.shopRowAreas = {};

            const rect = lobbyCanvas.getBoundingClientRect();
            const mouseX = e.clientX - rect.left;
            const mouseY = e.clientY - rect.top;

            console.log(`Mouse at: ${mouseX}, ${mouseY}, deltaX: ${e.deltaX}, deltaY: ${e.deltaY}, shift: ${e.shiftKey}`);

            // Find which row the mouse is over
            let targetRow = null;
            let rowInfo = null;

            for (const [color, area] of Object.entries(window.shopRowAreas)) {
                const rowStartY = area.y - (window.shopScrollOffsetY || 0);
                const rowEndY = rowStartY + area.height;

                console.log(`Checking row ${color}: rowY ${rowStartY}-${rowEndY}, mouseY: ${mouseY}`);

                if (mouseY >= rowStartY && mouseY <= rowEndY && mouseX > 80 && mouseX < lobbyCanvas.width - 80) {
                    targetRow = color;
                    rowInfo = area;
                    console.log(`Mouse is over row: ${targetRow}`);
                    break;
                }
            }

            // Determine scroll type
            let isHorizontalScroll = false;
            let scrollDelta = 0;

            // Check for horizontal scroll intent
            if (targetRow && (Math.abs(e.deltaX) > 2 || (e.shiftKey && Math.abs(e.deltaY) > 2))) {
                isHorizontalScroll = true;
                scrollDelta = Math.abs(e.deltaX) > 2 ? e.deltaX : e.deltaY;
                console.log(`Horizontal scroll detected for ${targetRow}, delta: ${scrollDelta}`);
            }

            if (isHorizontalScroll && targetRow && rowInfo) {
                // Initialize scroll offsets for this row if needed
                if (typeof window.shopRowScrollOffsets[targetRow] === 'undefined') {
                    window.shopRowScrollOffsets[targetRow] = 0;
                    console.log(`Initialized row scroll offset for ${targetRow}`);
                }
                if (typeof window.shopTargetScrollOffsets[targetRow] === 'undefined') {
                    window.shopTargetScrollOffsets[targetRow] = 0;
                    console.log(`Initialized target scroll offset for ${targetRow}`);
                }

                // Calculate scroll parameters
                const itemWidth = SHOP_SQUARE_SIZE + SHOP_GRID_SPACING;
                const scrollAmount = scrollDelta > 0 ? itemWidth * 1.5 : -itemWidth * 1.5;
                const currentOffset = window.shopTargetScrollOffsets[targetRow] || 0;
                const newOffset = currentOffset + scrollAmount;

                // Calculate max scroll
                const totalRowWidth = rowInfo.itemCount * itemWidth;
                const viewportWidth = lobbyCanvas.width - 160;
                const maxScrollX = Math.max(0, totalRowWidth - viewportWidth);

                // Apply new offset with bounds
                window.shopTargetScrollOffsets[targetRow] = Math.max(0, Math.min(maxScrollX, newOffset));

                console.log(`Horizontal scroll ${targetRow}: ${currentOffset} -> ${window.shopTargetScrollOffsets[targetRow]} (max: ${maxScrollX})`);
                console.log(`Row has ${rowInfo.itemCount} items, totalWidth: ${totalRowWidth}, viewportWidth: ${viewportWidth}`);

                return; // Exit early for horizontal scroll
            }

            // Vertical scrolling (default behavior)
            const verticalDelta = e.deltaY;
            window.shopTargetScrollOffsetY += verticalDelta > 0 ? scrollSpeed : -scrollSpeed;

            // Calculate max vertical scroll
            const contentHeight = Object.keys(window.shopRowAreas || {}).length * (SHOP_SQUARE_SIZE + 120);
            const viewportHeight = lobbyCanvas.height - 160;
            const maxScrollY = Math.max(0, contentHeight - viewportHeight);

            // Clamp vertical scroll
            window.shopTargetScrollOffsetY = Math.max(0, Math.min(maxScrollY, window.shopTargetScrollOffsetY));

            console.log(`Vertical scroll: ${window.shopScrollOffsetY} -> ${window.shopTargetScrollOffsetY} (max: ${maxScrollY})`);
        }
    });

    // Add touch support for mobile devices
    let touchStartX = 0;
    let touchStartY = 0;
    let touchCurrentRow = null;

    lobbyCanvas.addEventListener('touchstart', (e) => {
        if (gameState.isInLobby && gameState.showShop) {
            e.preventDefault();
            const touch = e.touches[0];
            const rect = lobbyCanvas.getBoundingClientRect();
            touchStartX = touch.clientX - rect.left;
            touchStartY = touch.clientY - rect.top;

            // Find which row the touch started in
            if (window.shopRowAreas) {
                for (const [color, area] of Object.entries(window.shopRowAreas)) {
                    const rowStartY = area.y - window.shopScrollOffsetY + 80;
                    const rowEndY = rowStartY + area.height;
                    if (touchStartY >= rowStartY && touchStartY <= rowEndY) {
                        touchCurrentRow = color;
                        break;
                    }
                }
            }
        }
    });

    lobbyCanvas.addEventListener('touchmove', (e) => {
        if (gameState.isInLobby && gameState.showShop) {
            e.preventDefault();
        }
    });

    lobbyCanvas.addEventListener('touchend', (e) => {
        if (gameState.isInLobby && gameState.showShop) {
            e.preventDefault();
            if (e.changedTouches.length > 0) {
                const touch = e.changedTouches[0];
                const rect = lobbyCanvas.getBoundingClientRect();
                                const touchEndX = touch.clientX - rect.left;
                const touchEndY = touch.clientY - rect.top;

                const deltaX = touchEndX - touchStartX;
                const deltaY = touchEndY - touchStartY;

                // If we started in a row and moved horizontally more than vertically
                if (touchCurrentRow && Math.abs(deltaX) > Math.abs(deltaY) && Math.abs(deltaX) > 30) {
                    // Initialize scroll offsets consistently
                    if (!window.shopRowScrollOffsets) {
                        window.shopRowScrollOffsets = {};
                    }
                    if (!window.shopTargetScrollOffsets) {
                        window.shopTargetScrollOffsets = {};
                    }

                    if (typeof window.shopRowScrollOffsets[touchCurrentRow] === 'undefined') {
                        window.shopRowScrollOffsets[touchCurrentRow] = 0;
                    }
                    if (typeof window.shopTargetScrollOffsets[touchCurrentRow] === 'undefined') {
                        window.shopTargetScrollOffsets[touchCurrentRow] = window.shopRowScrollOffsets[touchCurrentRow];
                    }

                    const rowArea = window.shopRowAreas[touchCurrentRow];
                    const itemWidth = rowArea.itemWidth;
                    const scrollAmount = deltaX > 0 ? -itemWidth * 2 : itemWidth * 2; // Swipe right = scroll left
                    window.shopTargetScrollOffsets[touchCurrentRow] += scrollAmount;

                    // Calculate max horizontal scroll for this row
                    const totalRowWidth = rowArea.itemCount * rowArea.itemWidth;
                    const viewportWidth = lobbyCanvas.width - 80;
                    const maxScrollX = Math.max(0, totalRowWidth - viewportWidth);

                    // Clamp target scroll
                    window.shopTargetScrollOffsets[touchCurrentRow] = Math.max(0, Math.min(maxScrollX, window.shopTargetScrollOffsets[touchCurrentRow]));
                }
                // Vertical scrolling for touch
                else if (Math.abs(deltaY) > Math.abs(deltaX) && Math.abs(deltaY) > 30) {
                    // Initialize target vertical scroll if needed
                    if (typeof window.shopTargetScrollOffsetY === 'undefined') {
                        window.shopTargetScrollOffsetY = window.shopScrollOffsetY || 0;
                    }

                    const scrollSpeed = 60;
                    window.shopTargetScrollOffsetY += deltaY > 0 ? -scrollSpeed * 3 : scrollSpeed * 3; // Swipe down = scroll up

                    // Calculate max vertical scroll
                    const contentHeight = Object.keys(window.shopRowAreas).length * (SHOP_SQUARE_SIZE + 80);
                    const viewportHeight = lobbyCanvas.height - 160;
                    const maxScrollY = Math.max(0, contentHeight - viewportHeight);

                    // Clamp target vertical scroll
                    window.shopTargetScrollOffsetY = Math.max(0, Math.min(maxScrollY, window.shopTargetScrollOffsetY));
                }

                touchCurrentRow = null;
            }
        }
    });
}

// Make functions global for onclick handlers (available immediately)
window.joinGame = joinGame;
window.returnToLobby = returnToLobby;
window.leaveLobby = function() {
    console.log('Going to lobby...');
    // Close shop if open
    if (gameState.showShop) {
        gameState.showShop = false;
        stopLobbyShopRendering();
    }

    // Reset to initial lobby state without reloading
    gameState.isInLobby = true;
    gameState.isConnected = false;
    gameState.showShop = false; // Ensure shop is closed

    // Show lobby screen if it's hidden
    const lobbyScreen = document.getElementById('lobbyScreen');
    if (lobbyScreen && lobbyScreen.classList.contains('hidden')) {
        lobbyScreen.classList.remove('hidden');
        lobbyScreen.style.animation = 'fadeIn 0.5s ease-out';
    }

    // Hide any game elements that might be showing
    const gameCanvas = document.getElementById('gameCanvas');
    const ui = document.getElementById('ui');
    const scoreProgress = document.getElementById('scoreProgressContainer');
    const centerBoxes = document.getElementById('centerBottomBoxes');

    if (gameCanvas) gameCanvas.classList.add('hidden');
    if (ui) ui.classList.add('hidden');
    if (scoreProgress) scoreProgress.classList.add('hidden');
    if (centerBoxes) centerBoxes.classList.add('hidden');

    // Make sure lobby background is running
    initializeLobbyBackground();
};

// Initialize on DOMContentLoaded
document.addEventListener('DOMContentLoaded', () => {
    initializeLobbyBackground();

    // Initialize currency display
    updateFortzDisplay();

    // Initialize shop category
    window.currentShopCategory = 'tanks';

    // Initialize shop scroll offsets
    window.shopScrollOffset = 0;
    window.shopScrollOffsetX = 0;
    window.shopScrollOffsetY = 0;
    window.shopTargetScrollOffsetY = 0; // Initialize target offset

    // Setup lobby shop handlers
    setupLobbyShopHandler();

    // Window resize handler
    window.addEventListener('resize', () => {
        const lobbyCanvas = document.getElementById('lobbyBackground');
        if (lobbyCanvas) {
            lobbyCanvas.width = window.innerWidth;
            lobbyCanvas.height = window.innerHeight;
        }

        if (canvas) {
            resizeCanvas();
        }
    });
});