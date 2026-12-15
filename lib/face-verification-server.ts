import { join, sep } from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import "@tensorflow/tfjs-backend-wasm";
import sharp from "sharp";

type Face = {
  faceScore?: number;
  boxScore?: number;
  score?: number;
  embedding?: number[];
  mesh?: [number, number, number][];
  real?: number;
  live?: number;
};

type Gesture = { face?: number; gesture: string };
type HumanInstance = {
  tf: {
    ready(): Promise<void>;
    tensor3d(data: Uint8Array, shape: [number, number, number]): { dispose(): void };
    dispose(value: unknown): void;
    getBackend(): string;
  };
  models: { load(): Promise<void>; list(): { name: string; loaded: boolean; size: number }[] };
  detect(input: unknown): Promise<{ face: Face[]; gesture: Gesture[] }>;
  match: { similarity(left: number[], right: number[], options: { order: number; multiplier: number; min: number; max: number }): number };
};

const FACE_MODEL_NAMES = ["blazeface", "facemesh", "faceres", "iris", "antispoof", "liveness"];
const engines = new Map<string, Promise<HumanInstance>>();
let inferenceQueue = Promise.resolve();

function createEngine(modelBaseUrl: string): Promise<HumanInstance> {
  const cached = engines.get(modelBaseUrl);
  if (cached) return cached;
  const pending = (async () => {
    const nodeModules = join(process.cwd(), "node_modules");
    const humanModuleUrl = pathToFileURL(join(nodeModules, "@vladmandic", "human", "dist", "human.node-wasm.js")).href;
    const HumanModule = await import(/* webpackIgnore: true */ humanModuleUrl) as { Human: new (config: Record<string, unknown>) => HumanInstance };
    const wasmDirectory = pathToFileURL(join(nodeModules, "@tensorflow", "tfjs-backend-wasm", "dist") + sep).href;
    const human = new HumanModule.Human({
      backend: "wasm",
      wasmPath: wasmDirectory,
      modelBasePath: new URL("/human-models/", modelBaseUrl).toString(),
      cacheModels: false,
      debug: false,
      filter: { enabled: false, return: false },
      face: {
        enabled: true,
        detector: { maxDetected: 3, rotation: true, minConfidence: 0.2 },
        mesh: { enabled: true },
        description: { enabled: true },
        iris: { enabled: true },
        antispoof: { enabled: true },
        liveness: { enabled: true },
        emotion: { enabled: false },
      },
      body: { enabled: false },
      hand: { enabled: false },
      object: { enabled: false },
      gesture: { enabled: true },
    });
    await human.tf.ready();
    await human.models.load();
    const models = human.models.list();
    const missing = FACE_MODEL_NAMES.filter((name) => !models.some((model) => model.name === name && model.loaded && model.size > 0));
    if (human.tf.getBackend() !== "wasm" || missing.length) throw new Error(`Face models failed to initialize: ${missing.join(", ") || human.tf.getBackend()}.`);
    return human;
  })();
  engines.set(modelBaseUrl, pending);
  void pending.catch(() => engines.delete(modelBaseUrl));
  return pending;
}

function imageBuffer(dataUrl: string) {
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw new Error("Face frames must be JPEG images.");
  const image = Buffer.from(match[1], "base64");
  if (!image.length || image.length > 450_000 || image.toString("base64") !== match[1]) throw new Error("Each face frame must be a valid JPEG under 450 KB.");
  return image;
}

async function detectJpeg(human: HumanInstance, jpeg: Buffer) {
  const decoded = await sharp(jpeg, { limitInputPixels: 4_000_000 }).rotate().toColourspace("srgb").removeAlpha().resize({ width: 480, height: 480, fit: "inside", withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
  if (decoded.info.channels !== 3 || decoded.info.width < 64 || decoded.info.height < 64) throw new Error("The face image is too small or uses an unsupported color format.");
  const tensor = human.tf.tensor3d(new Uint8Array(decoded.data), [decoded.info.height, decoded.info.width, 3]);
  try {
    return await human.detect(tensor);
  } finally {
    human.tf.dispose(tensor);
  }
}

function eyeOpenness(face: Face, eye: "left" | "right") {
  const mesh = face.mesh;
  if (!mesh || mesh.length <= 450) return null;
  const [upper, lower, outerTop, outerBottom] = eye === "left" ? [374, 386, 443, 450] : [145, 159, 223, 230];
  const upperPoint = mesh[upper];
  const lowerPoint = mesh[lower];
  const outerTopPoint = mesh[outerTop];
  const outerBottomPoint = mesh[outerBottom];
  if (!upperPoint || !lowerPoint || !outerTopPoint || !outerBottomPoint) return null;
  const eyeHeight = Math.abs(upperPoint[1] - lowerPoint[1]);
  const eyeWidth = Math.abs(outerTopPoint[1] - outerBottomPoint[1]);
  if (!Number.isFinite(eyeHeight) || !Number.isFinite(eyeWidth) || eyeWidth < 0.001) return null;
  return eyeHeight / eyeWidth;
}

export type FaceChallengeDirection = "left" | "right";

export async function verifyFaceChallenge(input: {
  modelBaseUrl: string;
  profilePhoto: Buffer;
  challengeDirection: FaceChallengeDirection;
  frames: string[];
}) {
  if (input.frames.length !== 5) throw new Error("The challenge needs five frames: a centered face, turns to both sides, eyes closed, and eyes open again.");
  const human = await createEngine(input.modelBaseUrl);
  const profileResult = await detectJpeg(human, input.profilePhoto);
  if (profileResult.face.length !== 1 || !profileResult.face[0]?.embedding?.length) throw new Error("Your saved profile photo must show one clear face. Update it and try again.");
  const profileEmbedding = profileResult.face[0].embedding;

  const analyzed: { face: Face; gestures: Set<string>; jpeg: Buffer }[] = [];
  for (const frame of input.frames) {
    const jpeg = imageBuffer(frame);
    const result = await detectJpeg(human, jpeg);
    if (result.face.length !== 1 || !result.face[0]?.embedding?.length) throw new Error("Keep just one clear face in the camera and retry the challenge.");
    const gestureSet = new Set(result.gesture.filter((gesture) => gesture.face === 0).map((gesture) => gesture.gesture));
    analyzed.push({ face: result.face[0], gestures: gestureSet, jpeg });
  }

  const [centerFrame, firstTurnFrame, secondTurnFrame, closedFrame, openFrame] = analyzed;
  const blinkGestures = ["blink left eye", "blink right eye"];
  const hasBlink = (frame: typeof centerFrame) => blinkGestures.some((gesture) => frame.gestures.has(gesture));
  const bothEyesClosed = (frame: typeof centerFrame) => {
    const left = eyeOpenness(frame.face, "left");
    const right = eyeOpenness(frame.face, "right");
    if (left !== null && right !== null) return left < 0.18 && right < 0.18;
    return blinkGestures.every((gesture) => frame.gestures.has(gesture));
  };
  const blinkCapturedAndReleased = (["left", "right"] as const).some((eye) => {
    const closed = eyeOpenness(closedFrame.face, eye);
    const open = eyeOpenness(openFrame.face, eye);
    return closed !== null && open !== null && closed <= 0.32 && open >= Math.max(0.16, closed * 1.08);
  });
  const oppositeDirection = input.challengeDirection === "left" ? "right" : "left";
  if (!centerFrame.gestures.has("facing center")) throw new Error("Start facing the camera straight on, then retry.");
  if (!firstTurnFrame.gestures.has(`facing ${input.challengeDirection}`)) throw new Error(`Turn toward the ${input.challengeDirection} side of the camera preview, then retry.`);
  if (!secondTurnFrame.gestures.has(`facing ${oppositeDirection}`)) throw new Error(`Turn toward the ${oppositeDirection} side of the camera preview, then retry.`);
  if ((!hasBlink(closedFrame) && !blinkCapturedAndReleased) || bothEyesClosed(openFrame)) throw new Error("The server could not confirm the requested blink. Blink once after turning, then retry.");

  const scoredFrames = [centerFrame, firstTurnFrame, secondTurnFrame, openFrame];
  const scores = scoredFrames.map(({ face }) => human.match.similarity(profileEmbedding, face.embedding!, { order: 2, multiplier: 20, min: 0.2, max: 0.8 }));
  const matchingScores = scores.filter((score) => score >= 0.5);
  const strongestScores = [...scores].sort((left, right) => right - left).slice(0, 2);
  const similarity = strongestScores.reduce((sum, score) => sum + score, 0) / strongestScores.length;
  if (matchingScores.length < 2 || similarity < 0.5) throw new Error("The live face did not match the saved profile photo closely enough. Use a clear front-facing profile photo, improve the lighting, and try again.");

  const liveFrames = scoredFrames.filter(({ face }) => (face.real ?? 0) >= 0.6 && (face.live ?? 0) >= 0.6);
  if (liveFrames.length < 2) throw new Error("The server liveness check could not confirm a live face. Use the camera directly in good lighting and try again.");
  const averageConfidence = scoredFrames.reduce((sum, { face }) => sum + (face.faceScore ?? face.boxScore ?? face.score ?? 0), 0) / scoredFrames.length;
  if (averageConfidence < 0.6) throw new Error("The camera frames were not clear enough. Move closer and retry.");

  const capture = openFrame.jpeg;
  return {
    similarity: Number(similarity.toFixed(4)),
    captureSha256: createHash("sha256").update(capture).digest("hex"),
    captureFrameIndex: 4,
    livenessPassed: true,
  };
}

export async function serializeFaceInference<T>(operation: () => Promise<T>) {
  const previous = inferenceQueue;
  let release!: () => void;
  inferenceQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try { return await operation(); }
  finally { release(); }
}
