export type PerfPlatform = "android" | "ios" | "web" | "desktop"
export type PerfQuality = "low" | "medium" | "high" | "ultra"
export interface PerfTaaOptions {
  upscale?: number
  feedback?: number
  sharpness?: number
  viewmodel?: number
}

export interface PerfProfile {
  platform: PerfPlatform
  isAndroid: boolean
  isIos: boolean
  isWeb: boolean
  isDesktop: boolean

  frameRateCap: number
  studioAntialias: boolean | 2 | 4 | "taa"
  studioTaa?: PerfTaaOptions
  studioRenderScale: number
  studioDynamicRes: boolean | { min?: number }
  anisotropy: number

  arAntialias: boolean | 2 | 4 | "taa"
  arRenderScale: number
  arDynamicRes: boolean | { min?: number }

  studioBloomIntensity: number
  studioBloomLevels: number
  studioBloomQuality: PerfQuality
  arBloomIntensity: number
  arBloomLevels: number
  arBloomQuality: PerfQuality
  dynamicOverdriveBloom: boolean
  enableHdr: boolean

  studioShadowsQuality: 0 | 1 | 2 | 3
  arShadowsQuality: 0 | 1 | 2 | 3
  shadowDistanceStudio: number
  shadowDistanceAr: number

  rimRange: number
  flashCount: number

  maxSpheres: number
  sphereReserve: number
  sphereSegW: number
  sphereSegH: number
  dotSegW: number
  dotSegH: number
  previewDotCount: number

  trailTime: number
  trailMinDistance: number
  trailMaxPoints: number
  trailSmooth: boolean
  enableWakeParticles: boolean
  wakeMaxParticles: number
  wakeRateOverDist: number

  burstSlots: number
  burstMaxParticles: number
  burstSpawnCount: number
  dustRate: number
  dustMaxParticles: number

  canvasSize: number
  canvasMinInterval: number
  canvasIdleInterval: number
  canvasMaxRipples: number
  canvasStarCount: number
  canvasMaxLinks: number
  canvasDoubleRipple: boolean
  canvasCathedralBeam: boolean

  hudBlur: number
  hudBarBlur: number
  hudModalBlur: number
  opaqueHudBg: boolean

  resonanceBuckets: number
  dragPreviewInterval: number

  fallbackNoteInterval: number
  fallbackMaxVoices: number
  hapticInterval: number
  enableHaptics: boolean
  hrtfVoices: number
}

function resolvePlatform(): PerfPlatform {
  const p = device.platform
  if (p === "android") return "android"
  if (p === "ios") return "ios"
  if (p === "desktop") return "desktop"
  return "web"
}

function buildPerfProfile(): PerfProfile {
  const platform = resolvePlatform()
  const dpr = Math.max(1, device.pixelRatio || 1)

  if (platform === "android") {
    return {
      platform,
      isAndroid: true,
      isIos: false,
      isWeb: false,
      isDesktop: false,
      frameRateCap: 60,
      studioAntialias: false,
      studioRenderScale: 0.78,
      studioDynamicRes: { min: 0.6 },
      anisotropy: 1,
      arAntialias: false,
      arRenderScale: 0.72,
      arDynamicRes: { min: 0.58 },
      studioBloomIntensity: 0.42,
      studioBloomLevels: 4,
      studioBloomQuality: "low",
      arBloomIntensity: 0.32,
      arBloomLevels: 3,
      arBloomQuality: "low",
      dynamicOverdriveBloom: false,
      enableHdr: false,
      studioShadowsQuality: 0,
      arShadowsQuality: 1,
      shadowDistanceStudio: 22,
      shadowDistanceAr: 2.8,
      rimRange: 9.5,
      flashCount: 1,
      maxSpheres: 10,
      sphereReserve: 4,
      sphereSegW: 14,
      sphereSegH: 10,
      dotSegW: 8,
      dotSegH: 6,
      previewDotCount: 18,
      trailTime: 0.36,
      trailMinDistance: 0.075,
      trailMaxPoints: 36,
      trailSmooth: false,
      enableWakeParticles: false,
      wakeMaxParticles: 0,
      wakeRateOverDist: 0,
      burstSlots: 3,
      burstMaxParticles: 32,
      burstSpawnCount: 8,
      dustRate: 5,
      dustMaxParticles: 36,
      canvasSize: 256,
      canvasMinInterval: 0.1,
      canvasIdleInterval: 0.3,
      canvasMaxRipples: 5,
      canvasStarCount: 32,
      canvasMaxLinks: 14,
      canvasDoubleRipple: false,
      canvasCathedralBeam: false,
      hudBlur: 0,
      hudBarBlur: 0,
      hudModalBlur: 0,
      opaqueHudBg: true,
      resonanceBuckets: 10,
      dragPreviewInterval: 0.025,
      fallbackNoteInterval: 0.12,
      fallbackMaxVoices: 4,
      hapticInterval: 0.085,
      enableHaptics: true,
      hrtfVoices: 8,
    }
  }

  if (platform === "ios") {
    return {
      platform,
      isAndroid: false,
      isIos: true,
      isWeb: false,
      isDesktop: false,
      frameRateCap: 60,
      studioAntialias: "taa",
      studioTaa: {
        upscale: dpr >= 2.5 ? 0.78 : 0.88,
        feedback: 0.2,
        sharpness: 0.45,
      },
      studioRenderScale: 1,
      studioDynamicRes: { min: 0.72 },
      anisotropy: 2,
      arAntialias: false,
      arRenderScale: 0.82,
      arDynamicRes: { min: 0.65 },
      studioBloomIntensity: 0.46,
      studioBloomLevels: 5,
      studioBloomQuality: "medium",
      arBloomIntensity: 0.36,
      arBloomLevels: 4,
      arBloomQuality: "low",
      dynamicOverdriveBloom: true,
      enableHdr: false,
      studioShadowsQuality: 1,
      arShadowsQuality: 1,
      shadowDistanceStudio: 22,
      shadowDistanceAr: 3.0,
      rimRange: 11.5,
      flashCount: 2,
      maxSpheres: 14,
      sphereReserve: 4,
      sphereSegW: 16,
      sphereSegH: 12,
      dotSegW: 10,
      dotSegH: 8,
      previewDotCount: 22,
      trailTime: 0.45,
      trailMinDistance: 0.045,
      trailMaxPoints: 64,
      trailSmooth: true,
      enableWakeParticles: true,
      wakeMaxParticles: 24,
      wakeRateOverDist: 12,
      burstSlots: 4,
      burstMaxParticles: 48,
      burstSpawnCount: 14,
      dustRate: 8,
      dustMaxParticles: 64,
      canvasSize: 384,
      canvasMinInterval: 0.05,
      canvasIdleInterval: 0.18,
      canvasMaxRipples: 8,
      canvasStarCount: 44,
      canvasMaxLinks: 20,
      canvasDoubleRipple: true,
      canvasCathedralBeam: true,
      hudBlur: 18,
      hudBarBlur: 20,
      hudModalBlur: 24,
      opaqueHudBg: false,
      resonanceBuckets: 20,
      dragPreviewInterval: 0.016,
      fallbackNoteInterval: 0.095,
      fallbackMaxVoices: 6,
      hapticInterval: 0.06,
      enableHaptics: true,
      hrtfVoices: 8,
    }
  }

  if (platform === "desktop") {
    return {
      platform,
      isAndroid: false,
      isIos: false,
      isWeb: false,
      isDesktop: true,
      frameRateCap: 0,
      studioAntialias: "taa",
      studioTaa: {
        upscale: dpr >= 2 ? 0.85 : 1,
        feedback: 0.18,
        sharpness: dpr >= 2 ? 0.35 : 0,
      },
      studioRenderScale: 1,
      studioDynamicRes: { min: 0.72 },
      anisotropy: 4,
      arAntialias: false,
      arRenderScale: 1,
      arDynamicRes: false,
      studioBloomIntensity: 0.46,
      studioBloomLevels: 6,
      studioBloomQuality: "medium",
      arBloomIntensity: 0.38,
      arBloomLevels: 5,
      arBloomQuality: "medium",
      dynamicOverdriveBloom: true,
      enableHdr: Boolean(device.hdr?.available),
      studioShadowsQuality: 1,
      arShadowsQuality: 1,
      shadowDistanceStudio: 24,
      shadowDistanceAr: 3.5,
      rimRange: 12.0,
      flashCount: 2,
      maxSpheres: 16,
      sphereReserve: 6,
      sphereSegW: 20,
      sphereSegH: 14,
      dotSegW: 12,
      dotSegH: 8,
      previewDotCount: 22,
      trailTime: 0.48,
      trailMinDistance: 0.04,
      trailMaxPoints: 80,
      trailSmooth: true,
      enableWakeParticles: true,
      wakeMaxParticles: 32,
      wakeRateOverDist: 16,
      burstSlots: 4,
      burstMaxParticles: 64,
      burstSpawnCount: 18,
      dustRate: 10,
      dustMaxParticles: 84,
      canvasSize: 512,
      canvasMinInterval: 0.036,
      canvasIdleInterval: 0.14,
      canvasMaxRipples: 10,
      canvasStarCount: 52,
      canvasMaxLinks: 24,
      canvasDoubleRipple: true,
      canvasCathedralBeam: true,
      hudBlur: 18,
      hudBarBlur: 20,
      hudModalBlur: 24,
      opaqueHudBg: false,
      resonanceBuckets: 20,
      dragPreviewInterval: 0.016,
      fallbackNoteInterval: 0.09,
      fallbackMaxVoices: 8,
      hapticInterval: 0.06,
      enableHaptics: false,
      hrtfVoices: 12,
    }
  }

  // Web / LeStore Web Player / Web Lite
  return {
    platform,
    isAndroid: false,
    isIos: false,
    isWeb: true,
    isDesktop: false,
    frameRateCap: 0,
    studioAntialias: false,
    studioRenderScale: dpr >= 2 ? 0.78 : 0.88,
    studioDynamicRes: { min: 0.62 },
    anisotropy: 1,
    arAntialias: false,
    arRenderScale: 0.78,
    arDynamicRes: { min: 0.62 },
    studioBloomIntensity: 0.44,
    studioBloomLevels: 4,
    studioBloomQuality: "low",
    arBloomIntensity: 0.32,
    arBloomLevels: 3,
    arBloomQuality: "low",
    dynamicOverdriveBloom: false,
    enableHdr: false,
    studioShadowsQuality: 0,
    arShadowsQuality: 0,
    shadowDistanceStudio: 22,
    shadowDistanceAr: 3.0,
    rimRange: 10.5,
    flashCount: 1,
    maxSpheres: 12,
    sphereReserve: 4,
    sphereSegW: 14,
    sphereSegH: 10,
    dotSegW: 8,
    dotSegH: 6,
    previewDotCount: 20,
    trailTime: 0.42,
    trailMinDistance: 0.06,
    trailMaxPoints: 48,
    trailSmooth: false,
    enableWakeParticles: false,
    wakeMaxParticles: 0,
    wakeRateOverDist: 0,
    burstSlots: 3,
    burstMaxParticles: 40,
    burstSpawnCount: 12,
    dustRate: 6,
    dustMaxParticles: 48,
    canvasSize: 256,
    canvasMinInterval: 0.08,
    canvasIdleInterval: 0.25,
    canvasMaxRipples: 6,
    canvasStarCount: 36,
    canvasMaxLinks: 16,
    canvasDoubleRipple: false,
    canvasCathedralBeam: false,
    hudBlur: 0,
    hudBarBlur: 0,
    hudModalBlur: 0,
    opaqueHudBg: true,
    resonanceBuckets: 10,
    dragPreviewInterval: 0.025,
    fallbackNoteInterval: 0.095,
    fallbackMaxVoices: 6,
    hapticInterval: 0.08,
    enableHaptics: false,
    hrtfVoices: 8,
  }
}

export const PERF: PerfProfile = buildPerfProfile()
