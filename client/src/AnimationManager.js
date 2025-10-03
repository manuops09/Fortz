// AnimationManager - Handles frame-based animations for tanks and weapons
class AnimationManager {
    constructor() {
        this.animations = new Map(); // Store animation instances by ID
        this.animationStates = {
            IDLE: 'idle',
            MOVING: 'moving', 
            SHOOTING: 'shooting',
            RELOADING: 'reloading'
        };
    }

    // Create a new animation instance
    createAnimation(id, config) {
        const animation = {
            id,
            type: config.type, // 'tank' or 'weapon'
            state: this.animationStates.IDLE,
            frameIndex: 0,
            frameTimer: 0,
            frameDuration: config.frameDuration || 100, // ms per frame
            frames: config.frames || [],
            loop: config.loop !== false, // default to looping
            onComplete: config.onComplete || null,
            lastFrameTime: Date.now(),
            isPlaying: false,
            speed: config.speed || 1.0 // animation speed multiplier
        };
        
        this.animations.set(id, animation);
        return animation;
    }

    // Update all animations - call this in the main game loop
    update() {
        const currentTime = Date.now();
        
        for (const [id, animation] of this.animations) {
            if (!animation.isPlaying) continue;
            
            const deltaTime = currentTime - animation.lastFrameTime;
            animation.frameTimer += deltaTime;
            animation.lastFrameTime = currentTime;
            
            const adjustedFrameDuration = animation.frameDuration / animation.speed;
            
            if (animation.frameTimer >= adjustedFrameDuration) {
                animation.frameTimer = 0;
                animation.frameIndex++;
                
                if (animation.frameIndex >= animation.frames.length) {
                    if (animation.loop) {
                        animation.frameIndex = 0;
                    } else {
                        animation.frameIndex = animation.frames.length - 1;
                        animation.isPlaying = false;
                        // Execute onComplete callback if it exists
                        if (animation.onComplete && typeof animation.onComplete === 'function') {
                            animation.onComplete(animation);
                        }
                    }
                }
            }
        }
    }

    // Set animation state and start appropriate animation
    setState(id, state, options = {}) {
        const animation = this.animations.get(id);
        if (!animation) return;
        
        // Don't restart if already in this state and playing
        if (animation.state === state && animation.isPlaying && !options.restart) {
            return;
        }
        
        animation.state = state;
        animation.frameIndex = 0;
        animation.frameTimer = 0;
        animation.isPlaying = true;
        animation.lastFrameTime = Date.now();
        
        if (options.speed) {
            animation.speed = options.speed;
        }
        
        // Set frames based on state
        this.updateAnimationFrames(animation);
    }

    // Update animation frames based on current state
    updateAnimationFrames(animation) {
        const baseFrames = this.getBaseFrames(animation.type);
        
        switch (animation.state) {
            case this.animationStates.IDLE:
                animation.frames = [baseFrames[0]]; // First frame only
                animation.loop = true;
                animation.frameDuration = 1000; // Slow for idle
                break;
                
            case this.animationStates.MOVING:
                animation.frames = baseFrames; // All frames for movement
                animation.loop = true;
                animation.frameDuration = 150; // Fast for movement
                break;
                
            case this.animationStates.SHOOTING:
                if (animation.type === 'weapon') {
                    animation.frames = baseFrames; // All frames for shooting
                    animation.loop = false;
                    animation.frameDuration = 50; // Very fast for shooting
                } else {
                    // Tank body during shooting
                    animation.frames = baseFrames;
                    animation.loop = false;
                    animation.frameDuration = 80;
                }
                break;
                
            case this.animationStates.RELOADING:
                animation.frames = baseFrames.slice().reverse(); // Reverse frames
                animation.loop = false;
                animation.frameDuration = 100;
                break;
        }
    }

    // Get base frames for animation type (placeholder - will be replaced with actual frames)
    getBaseFrames(type) {
        // For now return indices, later this will reference actual image frames
        if (type === 'weapon') {
            return [0, 1, 2, 3]; // Weapon animation frames
        } else {
            return [0, 1, 2, 3, 4, 5]; // Tank body animation frames
        }
    }

    // Get current frame for an animation
    getCurrentFrame(id) {
        const animation = this.animations.get(id);
        if (!animation || !animation.frames.length) return 0;
        
        return animation.frames[animation.frameIndex] || 0;
    }

    // Check if animation is playing
    isPlaying(id) {
        const animation = this.animations.get(id);
        return animation ? animation.isPlaying : false;
    }

    // Stop animation
    stop(id) {
        const animation = this.animations.get(id);
        if (animation) {
            animation.isPlaying = false;
        }
    }

    // Start/resume animation
    play(id) {
        const animation = this.animations.get(id);
        if (animation) {
            animation.isPlaying = true;
            animation.lastFrameTime = Date.now();
        }
    }

    // Remove animation
    remove(id) {
        this.animations.delete(id);
    }

    // Get animation info for debugging
    getAnimationInfo(id) {
        const animation = this.animations.get(id);
        if (!animation) return null;
        
        return {
            id: animation.id,
            type: animation.type,
            state: animation.state,
            frameIndex: animation.frameIndex,
            totalFrames: animation.frames.length,
            isPlaying: animation.isPlaying,
            speed: animation.speed
        };
    }
}

// Tank-specific animation helpers
class TankAnimationManager extends AnimationManager {
    // Create tank body animation
    createTankBodyAnimation(playerId, tankConfig) {
        return this.createAnimation(`tank_body_${playerId}`, {
            type: 'tank',
            frameDuration: 150,
            loop: true,
            frames: [0] // Start with idle frame
        });
    }

    // Create weapon animation
    createWeaponAnimation(playerId, weaponConfig) {
        return this.createAnimation(`weapon_${playerId}`, {
            type: 'weapon',
            frameDuration: 100,
            loop: false,
            frames: [0] // Start with idle frame
        });
    }

    // Update tank movement animation based on velocity
    updateMovementAnimation(playerId, velocity) {
        const speed = Math.sqrt(velocity.x * velocity.x + velocity.y * velocity.y);
        const bodyAnimId = `tank_body_${playerId}`;
        
        if (speed > 0.5) {
            // Tank is moving
            const animationSpeed = Math.min(speed / 3, 2.0); // Scale speed
            this.setState(bodyAnimId, this.animationStates.MOVING, { 
                speed: animationSpeed 
            });
        } else {
            // Tank is idle
            this.setState(bodyAnimId, this.animationStates.IDLE);
        }
    }

    // Trigger shooting animation
    triggerShootingAnimation(playerId) {
        const weaponAnimId = `weapon_${playerId}`;
        const bodyAnimId = `tank_body_${playerId}`;
        
        // Start weapon shooting animation
        this.setState(weaponAnimId, this.animationStates.SHOOTING, {
            restart: true,
            onComplete: (animation) => {
                // Return to idle after shooting
                this.setState(weaponAnimId, this.animationStates.IDLE);
            }
        });
        
        // Add subtle body recoil animation
        this.setState(bodyAnimId, this.animationStates.SHOOTING, {
            restart: true,
            onComplete: (animation) => {
                // Return to previous state after recoil
                const velocity = this.getPlayerVelocity(playerId);
                this.updateMovementAnimation(playerId, velocity);
            }
        });
    }

    // Helper to get player velocity (connected to actual game state)
    getPlayerVelocity(playerId) {
        if (playerId === window.gameState?.playerId && window.tankVelocity) {
            return window.tankVelocity;
        }
        // For other players, estimate from position changes
        const player = window.gameState?.players[playerId];
        if (player && player.lastPosition) {
            const dx = player.x - player.lastPosition.x;
            const dy = player.y - player.lastPosition.y;
            return { x: dx * 60, y: dy * 60 }; // Scale to per-second velocity
        }
        return { x: 0, y: 0 };
    }
}

// Export the animation managers
window.AnimationManager = AnimationManager;
window.TankAnimationManager = TankAnimationManager;

// Create global instance
window.tankAnimationManager = new TankAnimationManager();