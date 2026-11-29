import { Suspense, useMemo, useRef, useState } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { Environment, PerformanceMonitor, useEnvironment } from '@react-three/drei'
import { Bloom, BrightnessContrast, EffectComposer, HueSaturation, N8AO, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { Physics } from '@react-three/rapier'
import { ToneMappingMode } from 'postprocessing'
import { DataUtils, HalfFloatType, type DirectionalLight } from 'three'
import { BUILDINGS } from '../village'
import { Building } from './Building'
import { Buggies } from './Buggy'
import { Enemies } from './Enemies'
import { Interiors } from './Interiors'
import { Loot } from './Loot'
import { Shooting } from './Shooting'
import { Nature } from './Nature'
import { Player } from './Player'
import { SUN } from './sun'

const HAZE = '#c4dbf2'
const SKY = '/assets/sky/kloofendal_48d_partly_cloudy_puresky_2k.hdr'

/** Compass bearing we want the sun to shine from, so shadows fall across the road. */
const SUN_BEARING = Math.atan2(-0.52, 0.56)

/**
 * A photographed sky. It is the backdrop and also lights the scene. We find the
 * sun in the photo, turn the sky so it sits where we want it, and aim the
 * shadow-casting light from the same direction.
 */
function PhotoSky() {
  const map = useEnvironment({ files: SKY })

  const turn = useMemo(() => {
    const { data, width, height } = map.image as { data: Uint16Array | Float32Array; width: number; height: number }
    const half = map.type === HalfFloatType
    let best = -1
    let bu = 0
    let bv = 0
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const i = (y * width + x) * 4
        const r = half ? DataUtils.fromHalfFloat(data[i]) : data[i]
        const g = half ? DataUtils.fromHalfFloat(data[i + 1]) : data[i + 1]
        const b = half ? DataUtils.fromHalfFloat(data[i + 2]) : data[i + 2]
        const lum = r + g + b
        if (lum > best) {
          best = lum
          bu = x / width
          bv = y / height
        }
      }
    }
    /* the sun is above the horizon, whichever way up the rows are stored */
    const elevation = Math.abs(bv - 0.5) * Math.PI
    const phi = (bu - 0.5) * Math.PI * 2
    const photoBearing = Math.atan2(Math.cos(phi), Math.sin(phi))
    const flat = Math.cos(elevation)
    SUN.set(Math.sin(SUN_BEARING) * flat, Math.sin(elevation), Math.cos(SUN_BEARING) * flat).normalize()
    return SUN_BEARING - photoBearing
  }, [map])

  return (
    <Environment map={map} background backgroundRotation={[0, turn, 0]} environmentRotation={[0, turn, 0]} environmentIntensity={1.15} backgroundIntensity={1} />
  )
}

const flag = (name: string) => import.meta.env.DEV && !!localStorage.getItem(name)

/** Development only: lets the frame rate be profiled from the console. */
function Probe() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const setDpr = useThree((s) => s.setDpr)
  const setFrameloop = useThree((s) => s.setFrameloop)
  const advance = useThree((s) => s.advance)
  const clock = useThree((s) => s.clock)
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__three = { gl, scene, setDpr, setFrameloop, advance, clock }
  return null
}

export function Scene() {
  const sun = useRef<DirectionalLight>(null)
  /* sharpness follows the frame rate: drawn finer on a fast machine, coarser on a slow one */
  const [dpr, setDpr] = useState(() => Math.min(window.devicePixelRatio, 1.25))
  return (
    <Canvas
      className="scene"
      shadows
      dpr={dpr}
      camera={{ fov: 55, near: 0.07, far: 3000, position: [0, 15, 66] }}
      gl={{ antialias: false, powerPreference: 'high-performance' }}
    >
      <Probe />
      <PerformanceMonitor
        bounds={() => [42, 57]}
        flipflops={3}
        onIncline={() => setDpr((d) => Math.min(window.devicePixelRatio, 1.5, d + 0.25))}
        onDecline={() => setDpr((d) => Math.max(1, d - 0.25))}
        onFallback={() => setDpr(1)}
      />
      <color attach="background" args={['#b9cbe0']} />
      <fogExp2 attach="fog" args={[HAZE, 0.0015]} />
      <Suspense fallback={<hemisphereLight args={['#c9dcff', '#7a6442', 1.2]} />}>
        <PhotoSky />
      </Suspense>
      <directionalLight
        ref={sun}
        color="#fff4e0"
        intensity={3.6}
        castShadow
        shadow-mapSize={[4096, 4096]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.06}
        shadow-camera-left={-60}
        shadow-camera-right={60}
        shadow-camera-top={60}
        shadow-camera-bottom={-60}
        shadow-camera-near={1}
        shadow-camera-far={260}
      />
      <Suspense fallback={null}>
        <Physics gravity={[0, -24, 0]}>
          <Nature />
          {BUILDINGS.map((b) => (
            <Building key={b.id} spec={b} />
          ))}
          <Suspense fallback={null}>
            <Interiors />
          </Suspense>
          <Shooting />
          <Buggies />
          <Suspense fallback={null}>
            <Loot />
            <Enemies />
          </Suspense>
          <Player sun={sun} />
        </Physics>
      </Suspense>
{!(import.meta.env.DEV && localStorage.getItem('nofx')) && (
            <EffectComposer multisampling={0}>
        {!flag("noao") && <N8AO
          ref={(pass: { autoDetectTransparency: boolean; configuration: { transparencyAware: boolean } } | null) => {
            /* Left to itself it spots the window glass and draws the whole scene, shadows and
               all, twice more each frame to keep the shading off it. That is not worth the cost. */
            if (!pass) return
            pass.autoDetectTransparency = false
            pass.configuration.transparencyAware = false
          }}
          halfRes
          aoRadius={1.4}
          intensity={2.4}
          distanceFalloff={1}
          quality="medium"
        />}
        {!flag("nobloom") && <Bloom mipmapBlur intensity={0.3} luminanceThreshold={1.1} luminanceSmoothing={0.3} />}
        <Vignette offset={0.3} darkness={0.3} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        {/* a bright, sunny grade: richer colour and a little more punch */}
        <HueSaturation saturation={0.22} />
        <BrightnessContrast brightness={0.02} contrast={0.1} />
        {!flag("nosmaa") && <SMAA />}
      </EffectComposer>
      )}
    </Canvas>
  )
}
