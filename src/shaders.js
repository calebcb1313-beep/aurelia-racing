// GLSL ES 3.00 shader library for the AURELIA renderer.
// Every effect in the graphics stack lives here: procedural noise, normal mapping,
// roughness maps, ambient occlusion, soft directional shadows, surface scattering,
// planar reflection, water caustics, fresnel rim light, volumetric fog, emissive bloom and ACES.
// Shaders live in ./shaders/*.js and are collected here as one object.
import { NOISE, SKY, SURFACE_COMMON } from './shaders/common.js';
import { SKY_VS, SKY_FS, TERRAIN_VS, TERRAIN_FS, ROAD_VS, ROAD_FS } from './shaders/world.js';
import { WATER_VS, WATER_FS, CAR_VS, CAR_FS } from './shaders/waterCar.js';
import { PROP_VS, PROP_FS, BUILDING_VS, BUILDING_FS, GATE_VS, GATE_FS, LAMP_VS, LAMP_FS } from './shaders/objects.js';
import { PLANE_VS, CURTAIN_FS, BEAM_FS, GLOW_VS, GLOW_FS, PARTICLE_VS, PARTICLE_FS } from './shaders/effects.js';
import { SHADOW_VS, SHADOW_INST_VS, SHADOW_FS, POST_VS, BRIGHT_FS, BLUR_FS, FINAL_FS } from './shaders/post.js';

export const shaders = {
  NOISE, SKY, SURFACE_COMMON, SKY_VS, SKY_FS, TERRAIN_VS, TERRAIN_FS, ROAD_VS, ROAD_FS, WATER_VS, WATER_FS, LAMP_VS, LAMP_FS,
  CAR_VS, CAR_FS, PROP_VS, PROP_FS, BUILDING_VS, BUILDING_FS, GATE_VS, GATE_FS, PLANE_VS, CURTAIN_FS, BEAM_FS,
  GLOW_VS, GLOW_FS, PARTICLE_VS, PARTICLE_FS, SHADOW_VS, SHADOW_INST_VS, SHADOW_FS,
  POST_VS, BRIGHT_FS, BLUR_FS, FINAL_FS,
};
