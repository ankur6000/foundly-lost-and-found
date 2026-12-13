"use client";

import { useEffect, useRef, useState } from "react";
import type { FaceResult } from "@vladmandic/human";
import { Camera, CheckCircle2, Clock3, LoaderCircle, Mail, RotateCcw, ShieldCheck } from "lucide-react";

type VerificationState = "idle" | "loading" | "scanning" | "verifying" | "matched" | "mismatch";
type ChallengeDirection = "left" | "right";

const CAMERA_START_TIMEOUT_MS = 12_000;
const FACE_MODEL_LOAD_TIMEOUT_MS = 60_000;

function stopMediaStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

function withTimeout<T>(promise: Promise<T>, message: string, timeoutMs = CAMERA_START_TIMEOUT_MS) {
  let timeoutId = 0;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => { timeoutId = window.setTimeout(() => reject(new Error(message)), timeoutMs); }),
  ]).finally(() => window.clearTimeout(timeoutId));
}

async function requestCameraStream(constraints: MediaStreamConstraints) {
  let timedOut = false;
  const pending = navigator.mediaDevices.getUserMedia(constraints);
  // Permission prompts can resolve after our timeout; stop such late streams.
  void pending.then((stream) => { if (timedOut) stopMediaStream(stream); }).catch(() => undefined);
  try {
    return await withTimeout(pending, "Camera startup timed out.");
  } catch (error) {
    timedOut = true;
    throw error;
  }
}

function waitForVideo(video: HTMLVideoElement, minimumReadyState: number) {
  if (video.readyState >= minimumReadyState && video.videoWidth > 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    let timeoutId = 0;
    const cleanup = () => {
      window.clearTimeout(timeoutId);
      video.removeEventListener("loadedmetadata", checkReady);
      video.removeEventListener("loadeddata", checkReady);
      video.removeEventListener("error", fail);
    };
    const checkReady = () => {
      if (video.readyState >= minimumReadyState && video.videoWidth > 0) {
        cleanup();
        resolve();
      }
    };
    const fail = () => {
      cleanup();
      reject(new Error("The browser could not read video from the selected camera."));
    };
    timeoutId = window.setTimeout(() => {
      cleanup();
      reject(new Error("Camera preview timed out before a video frame arrived."));
    }, CAMERA_START_TIMEOUT_MS);
    video.addEventListener("loadedmetadata", checkReady);
    video.addEventListener("loadeddata", checkReady);
    video.addEventListener("error", fail);
    checkReady();
  });
}

async function openCameraPreview(video: HTMLVideoElement) {
  const attempts: MediaStreamConstraints[] = [
    { audio: false, video: { facingMode: { ideal: "user" }, width: { ideal: 640 }, height: { ideal: 480 } } },
    { audio: false, video: true },
  ];
  let lastError: unknown;
  for (const constraints of attempts) {
    let stream: MediaStream | null = null;
    try {
      stream = await requestCameraStream(constraints);
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await waitForVideo(video, 1);
      await withTimeout(video.play(), "Camera preview playback timed out.");
      await waitForVideo(video, 2);
      return stream;
    } catch (error) {
      lastError = error;
      stopMediaStream(stream);
      video.srcObject = null;
    }
  }
  const name = lastError && typeof lastError === "object" && "name" in lastError ? String(lastError.name) : "";
  if (name === "NotAllowedError" || name === "SecurityError") throw new Error("Camera access is blocked. Allow camera permission for this site, then try again.");
  if (name === "NotFoundError" || name === "OverconstrainedError") throw new Error("No compatible camera was found. Connect or enable a camera, then try again.");
  throw new Error("The camera did not start. Close other camera apps, allow browser camera access, and try again.");
}

function measureFaceGuideFit(video: HTMLVideoElement, face: FaceResult) {
  const guide = video.parentElement?.querySelector<HTMLElement>(".face-guide");
  if (!guide || !video.videoWidth || !video.videoHeight) return { aligned: false, tooLarge: false, tooSmall: false };

  const videoRect = video.getBoundingClientRect();
  const guideRect = guide.getBoundingClientRect();
  const scale = Math.max(videoRect.width / video.videoWidth, videoRect.height / video.videoHeight);
  const renderedWidth = video.videoWidth * scale;
  const renderedHeight = video.videoHeight * scale;
  const cropX = (videoRect.width - renderedWidth) / 2;
  const cropY = (videoRect.height - renderedHeight) / 2;
  const [boxX, boxY, boxWidth, boxHeight] = face.boxRaw ?? [0, 0, 0, 0];
  const points: [number, number][] = face.meshRaw
    .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
    .map(([x, y]) => [x, y]);
  if (!points.length) {
    points.push([boxX, boxY], [boxX + boxWidth, boxY], [boxX, boxY + boxHeight], [boxX + boxWidth, boxY + boxHeight]);
  }
  const centerX = (guideRect.left + guideRect.right) / 2;
  const centerY = (guideRect.top + guideRect.bottom) / 2;
  const radius = Math.min(guideRect.width, guideRect.height) / 2;
  const tolerance = radius * 0.08;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let pointsInsideGuide = 0;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    const screenX = videoRect.right - (cropX + x * renderedWidth);
    const screenY = videoRect.top + cropY + y * renderedHeight;
    if (Math.hypot(screenX - centerX, screenY - centerY) <= radius + tolerance) pointsInsideGuide += 1;
  }
  const faceWidth = (maxX - minX) * renderedWidth;
  const faceHeight = (maxY - minY) * renderedHeight;

  return {
    aligned: pointsInsideGuide / points.length >= 0.95,
    tooLarge: Math.max(faceWidth, faceHeight) > radius * 2 + tolerance,
    tooSmall: faceHeight < radius * 0.5,
  };
}

/**
 * Browser-side inference guides the member through the challenge and captures
 * frames. The API independently verifies all frames and the profile match.
 */
export function FaceClaimVerification({
  profilePhotoAvailable,
  localPreview = false,
  profilePhotoUrl,
  requireEmailOtp = true,
  registeredPhone,
  registeredEmail,
  onVerified,
  onReset,
}: {
  profilePhotoAvailable: boolean;
  localPreview?: boolean;
  profilePhotoUrl?: string | null;
  requireEmailOtp?: boolean;
  registeredPhone?: string | null;
  registeredEmail?: string | null;
  onVerified: (verificationToken: string, similarity: number, photoDataUrl: string) => void;
  onReset: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const runningRef = useRef(false);
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<VerificationState>("idle");
  const [faceDetected, setFaceDetected] = useState(false);
  const [faceAligned, setFaceAligned] = useState(false);
  const [faceMatchStatus, setFaceMatchStatus] = useState<"pending" | "matched" | "invalid">("pending");
  const [blinkDetected, setBlinkDetected] = useState(false);
  const [leftTurnDetected, setLeftTurnDetected] = useState(false);
  const [rightTurnDetected, setRightTurnDetected] = useState(false);
  const [live, setLive] = useState(false);
  const [photoPreview, setPhotoPreview] = useState("");
  const [step, setStep] = useState("Ready to start");
  const [error, setError] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpAttemptId, setOtpAttemptId] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpMessage, setOtpMessage] = useState("");
  const [otpExpiresAt, setOtpExpiresAt] = useState<number | null>(null);
  const [otpSecondsLeft, setOtpSecondsLeft] = useState(0);
  const [otpCooldownExpiresAt, setOtpCooldownExpiresAt] = useState<number | null>(null);
  const [otpCooldownSecondsLeft, setOtpCooldownSecondsLeft] = useState(0);
  const [otpResendsRemaining, setOtpResendsRemaining] = useState(3);
  const [verifiedToken, setVerifiedToken] = useState("");
  const [verifiedDirection, setVerifiedDirection] = useState("");
  const [verifiedExpiresAt, setVerifiedExpiresAt] = useState<number | null>(null);
  const [verifiedSecondsLeft, setVerifiedSecondsLeft] = useState(0);

  function stopCamera() {
    runningRef.current = false;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  useEffect(() => () => stopCamera(), []);

  useEffect(() => {
    if (!otpSent || otpExpiresAt === null) return;
    const updateCountdown = () => setOtpSecondsLeft(Math.max(0, Math.ceil((otpExpiresAt - Date.now()) / 1000)));
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [otpSent, otpExpiresAt]);

  useEffect(() => {
    if (otpCooldownExpiresAt === null) return;
    const updateCountdown = () => {
      const secondsLeft = Math.max(0, Math.ceil((otpCooldownExpiresAt - Date.now()) / 1000));
      setOtpCooldownSecondsLeft(secondsLeft);
      if (secondsLeft === 0) {
        setOtpCooldownExpiresAt(null);
        setOtpResendsRemaining(3);
      }
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [otpCooldownExpiresAt]);

  useEffect(() => {
    if (!verifiedToken || verifiedExpiresAt === null) return;
    const updateCountdown = () => setVerifiedSecondsLeft(Math.max(0, Math.ceil((verifiedExpiresAt - Date.now()) / 1000)));
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [verifiedToken, verifiedExpiresAt]);

  useEffect(() => {
    if (!verifiedToken || verifiedExpiresAt === null || verifiedExpiresAt > Date.now()) return;
    setVerifiedToken("");
    setVerifiedDirection("");
    setVerifiedExpiresAt(null);
    setOtpMessage("The verified face-check session expired. Email a new secure code to continue.");
  }, [verifiedToken, verifiedSecondsLeft, verifiedExpiresAt]);

  async function startCheck(verifiedToken?: string, verifiedDirection?: string) {
    if (!profilePhotoAvailable) return;
    if (!consent) {
      setError("Please consent to the live face check and agreement photo first.");
      return;
    }
    if (requireEmailOtp && !verifiedToken) {
      setError("Verify the code sent to your registered email before starting the face check.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Live camera access needs a supported browser on HTTPS or localhost.");
      return;
    }

    setError("");
    setState("loading");
    setFaceDetected(false);
    setFaceAligned(false);
    setFaceMatchStatus("pending");
    setBlinkDetected(false);
    setLeftTurnDetected(false);
    setRightTurnDetected(false);
    setLive(false);
    setPhotoPreview("");
    setStep(localPreview ? "Preparing a local demo challenge…" : "Opening the verified face-check challenge…");
    onReset();
    stopCamera();

    try {
      let token = verifiedToken || "LOCAL_PREVIEW";
      let requestedDirection: ChallengeDirection = verifiedDirection === "left" || verifiedDirection === "right" ? verifiedDirection : Math.random() < 0.5 ? "left" : "right";
      if (!localPreview) {
        const challengeResponse = await fetch("/api/claims/face-verification", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "start", consent: true, verificationToken: token }),
          cache: "no-store",
        });
        const challenge = await challengeResponse.json();
        if (!challengeResponse.ok) throw new Error(challenge.error || "A secure face-check challenge could not be started.");
        token = String(challenge.verificationToken || "");
        requestedDirection = challenge.challengeDirection as ChallengeDirection;
      }
      if ((!localPreview && token.length < 40) || !["left", "right"].includes(requestedDirection)) throw new Error("The face-check service returned an invalid challenge. Try again.");
      const oppositeDirection = requestedDirection === "left" ? "right" : "left";

      const module = await import("@vladmandic/human");
      const human = new module.Human({
        backend: "webgl",
        modelBasePath: "/human-models/",
        cacheModels: true,
        debug: false,
        face: {
          enabled: true,
          detector: { maxDetected: 3, rotation: true, return: false },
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
      const video = videoRef.current;
      if (!video) throw new Error("The camera preview is unavailable. Close the claim form and try again.");
      streamRef.current = await openCameraPreview(video);
      setStep("Preparing face models…");
      await withTimeout(human.load(), "Face models could not be loaded. Check your connection and try again.", FACE_MODEL_LOAD_TIMEOUT_MS);
      let profileEmbedding: number[] | undefined;
      if (localPreview) {
        if (!profilePhotoUrl) throw new Error("Your local profile photo is unavailable. Upload it again and retry.");
        const photoResponse = await fetch(profilePhotoUrl, { cache: "no-store" });
        if (!photoResponse.ok) throw new Error("Your local profile photo could not be loaded. Upload it again and retry.");
        const photoBlob = await photoResponse.blob();
        const photoImage = new Image();
        const photoObjectUrl = URL.createObjectURL(photoBlob);
        try {
          photoImage.src = photoObjectUrl;
          await photoImage.decode();
          const imageScale = Math.min(1, 480 / Math.max(photoImage.naturalWidth, photoImage.naturalHeight));
          const referenceCanvas = document.createElement("canvas");
          referenceCanvas.width = Math.max(1, Math.round(photoImage.naturalWidth * imageScale));
          referenceCanvas.height = Math.max(1, Math.round(photoImage.naturalHeight * imageScale));
          const referenceContext = referenceCanvas.getContext("2d");
          if (!referenceContext) throw new Error("The profile photo could not be prepared for local scanning.");
          referenceContext.drawImage(photoImage, 0, 0, referenceCanvas.width, referenceCanvas.height);
          const profileResult = await human.detect(referenceCanvas);
          if (profileResult.face.length !== 1 || !profileResult.face[0]?.embedding?.length) {
            setFaceMatchStatus("invalid");
            throw new Error("Invalid match. The profile photo must show one clear face.");
          }
          profileEmbedding = profileResult.face[0].embedding;
        } finally {
          URL.revokeObjectURL(photoObjectUrl);
        }
      }
      setState("scanning");

      const frames: string[] = [];
      const localScores: number[] = [];
      const localLiveSignals: boolean[] = [];
      let stage: "center" | "turn" | "closed" | "open" = "center";
      let stableStageFrames = 0;
      let activeTurnDirection = requestedDirection;
      let turnsDetected = 0;
      let sawClosedEyes = false;
      let blinkStartedAt = 0;
      let blinkWasClosed = false;
      let stageStartedAt = Date.now();
      runningRef.current = true;

      const captureCanvas = document.createElement("canvas");
      const captureScale = Math.min(1, 640 / video.videoWidth);
      captureCanvas.width = Math.max(1, Math.round(video.videoWidth * captureScale));
      captureCanvas.height = Math.max(1, Math.round(video.videoHeight * captureScale));
      const captureContext = captureCanvas.getContext("2d");
      if (!captureContext) throw new Error("The camera frame could not be captured. Try again.");
      const captureFrame = () => captureCanvas.toDataURL("image/jpeg", 0.82);

      while (runningRef.current) {
        if (Date.now() - stageStartedAt > 90_000) {
          const timeoutMessage = stage === "center"
            ? "Alignment was not confirmed. Center your face in the red circle, look directly at the camera, and try again."
            : stage === "turn"
              ? "The head turn was not detected. Slowly turn toward " + activeTurnDirection + " and hold briefly, then try again."
              : "The blink was not confirmed. Blink once, open your eyes, and try again.";
          throw new Error(timeoutMessage);
        }
        captureContext.drawImage(video, 0, 0, captureCanvas.width, captureCanvas.height);
        const result = await human.detect(captureCanvas);
        if (!runningRef.current) return;
        const faces = result.face as FaceResult[];
        if (faces.length !== 1) {
          setFaceDetected(false);
          setFaceAligned(false);
          setLive(false);
          stableStageFrames = 0;
          setStep(faces.length > 1 ? "Only one face should be visible" : "Place one face inside the red circle");
          await new Promise((resolve) => window.setTimeout(resolve, 180));
          continue;
        }

        const face = faces[0];
        const gestures = result.gesture.map((gesture: { gesture: string }) => gesture.gesture);
        const turnGestureDetected = gestures.includes("facing " + activeTurnDirection);
        const eyesClosed = gestures.some((gesture) => gesture === "blink left eye" || gesture === "blink right eye");
        const now = human.now();
        if (eyesClosed && !blinkWasClosed) blinkStartedAt = now;
        if (!eyesClosed && blinkWasClosed && blinkStartedAt > 0) {
          const duration = now - blinkStartedAt;
          if (duration >= 10 && duration <= 3000) {
            sawClosedEyes = true;
            setBlinkDetected(true);
          }
          blinkStartedAt = 0;
        }
        blinkWasClosed = eyesClosed;
        const faceConfidence = face.faceScore ?? face.boxScore ?? face.score ?? 0;
        const isLive = (face.real ?? 0) >= 0.6 && (face.live ?? 0) >= 0.6;
        const hasClearFace = faceConfidence >= 0.55 && Boolean(face.embedding?.length);
        const faceGuideFit = measureFaceGuideFit(video, face);
        const aligned = hasClearFace && faceGuideFit.aligned && !faceGuideFit.tooSmall;
        setFaceDetected(hasClearFace);
        setFaceAligned(aligned);
        setLive(isLive);

        if (stage === "center") {
          if (!aligned) {
            stableStageFrames = 0;
            setStep(faceGuideFit.tooLarge ? "Move back until your whole face fits inside the circle" : faceGuideFit.tooSmall ? "Move closer so your face fills more of the circle" : "Center your face inside the circle and look straight ahead");
          } else if (!gestures.includes("facing center")) {
            stableStageFrames = 0;
            setStep("Alignment good — look straight at the camera");
          }
        }

        if (faceConfidence >= 0.55 && face.embedding?.length) {
          if (stage === "center" && aligned && gestures.includes("facing center")) {
            stableStageFrames += 1;
            if (stableStageFrames < 2) {
              await new Promise((resolve) => window.setTimeout(resolve, 120));
              continue;
            }
            frames.push(captureFrame());
            if (profileEmbedding) {
              localScores.push(human.match.similarity(profileEmbedding, face.embedding, { order: 2, multiplier: 20, min: 0.2, max: 0.8 }));
              localLiveSignals.push(isLive);
            }
            stage = "turn";
            stageStartedAt = Date.now();
            stableStageFrames = 0;
            setStep("Now turn your head toward " + activeTurnDirection);
          } else if (stage === "turn" && turnGestureDetected) {
            stableStageFrames += 1;
            if (stableStageFrames < 2) {
              await new Promise((resolve) => window.setTimeout(resolve, 120));
              continue;
            }
            frames.push(captureFrame());
            if (profileEmbedding) {
              localScores.push(human.match.similarity(profileEmbedding, face.embedding, { order: 2, multiplier: 20, min: 0.2, max: 0.8 }));
              localLiveSignals.push(isLive);
            }
            if (activeTurnDirection === "left") setLeftTurnDetected(true);
            else setRightTurnDetected(true);
            if (turnsDetected === 0) {
              turnsDetected = 1;
              activeTurnDirection = oppositeDirection;
              stageStartedAt = Date.now();
              stableStageFrames = 0;
              setStep("First turn complete. Now turn toward " + activeTurnDirection);
            } else {
              stage = "closed";
              stageStartedAt = Date.now();
              stableStageFrames = 0;
              setStep("Both turns complete. Blink once, then open your eyes");
            }
          } else if (stage === "turn") {
            stableStageFrames = 0;
          } else if (stage === "closed" && eyesClosed) {
            stableStageFrames += 1;
            if (stableStageFrames >= 2) {
              frames.push(captureFrame());
              stage = "open";
              stageStartedAt = Date.now();
              stableStageFrames = 0;
              setStep("Keep them open for a moment");
            }
          } else if (stage === "closed") {
            stableStageFrames = 0;
          } else if (stage === "open" && sawClosedEyes && !eyesClosed) {
            stableStageFrames += 1;
            setStep("Open your eyes and hold still");
            if (stableStageFrames < 2) {
              await new Promise((resolve) => window.setTimeout(resolve, 160));
              continue;
            }
            frames.push(captureFrame());
            setStep("The server is checking the live capture…");
            runningRef.current = false;
            stopCamera();
            if (profileEmbedding) {
              localScores.push(human.match.similarity(profileEmbedding, face.embedding, { order: 2, multiplier: 20, min: 0.2, max: 0.8 }));
              localLiveSignals.push(isLive);
              const localMatchScores = [...localScores].sort((left, right) => right - left).slice(0, 2);
              const localSimilarity = localMatchScores.reduce((sum, score) => sum + score, 0) / localMatchScores.length;
              if (localScores.filter((score) => score >= 0.5).length < 2 || localSimilarity < 0.5) {
                setFaceMatchStatus("invalid");
                throw new Error("Invalid match.");
              }
              if (localLiveSignals.filter(Boolean).length < 2) throw new Error("The browser demo could not confirm enough live camera frames. Use the camera directly in good lighting and try again.");
              setFaceMatchStatus("matched");
              setLeftTurnDetected(true);
              setRightTurnDetected(true);
              setBlinkDetected(true);
              setLive(true);
              const score = Number(localSimilarity.toFixed(4));
              const capturedPhoto = frames[4];
              setPhotoPreview(capturedPhoto);
              setStep("Local profile photo match passed");
              setState("matched");
              setVerifiedToken(""); setVerifiedDirection(""); setVerifiedExpiresAt(null);
              onVerified(token, score, capturedPhoto);
              return;
            }
            setState("verifying");
            setStep("The server is checking the live capture…");
            const verifyResponse = await fetch("/api/claims/face-verification", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "verify", verificationToken: token, frames }),
              cache: "no-store",
            });
            const verified = await verifyResponse.json();
            if (!verifyResponse.ok) {
              const retryableCapture = verified.retryable === true;
              if (verifyResponse.status === 409 || (verifyResponse.status === 422 && !retryableCapture)) {
                setVerifiedToken(""); setVerifiedDirection(""); setVerifiedExpiresAt(null);
                setOtpMessage("This face-check challenge has ended. Email a new secure code to try again.");
              }
              if (retryableCapture) setOtpMessage("Capture was not clear enough. Adjust your face or lighting, then try again with the same verified code.");
              if (/did not match the saved profile photo|saved profile photo must show one clear face/i.test(String(verified.error || ""))) {
                setFaceMatchStatus("invalid");
                throw new Error("Invalid match.");
              }
              throw new Error(retryableCapture ? verified.error || "The capture was not clear enough. Adjust your face or lighting and try again." : verified.error || "The server could not verify the face check.");
            }
            const capturedPhoto = frames[Number(verified.captureFrameIndex)];
            const score = Number(verified.similarity);
            if (!capturedPhoto || !Number.isFinite(score) || score < 0.5) throw new Error("The server did not approve this face match. Please try again.");
            setFaceMatchStatus("matched");
            setLeftTurnDetected(true);
            setRightTurnDetected(true);
            setBlinkDetected(true);
            setLive(true);
            setPhotoPreview(capturedPhoto);
            setStep("Face and liveness checks passed");
            setState("matched");
            setVerifiedToken(""); setVerifiedDirection(""); setVerifiedExpiresAt(null);
            onVerified(token, score, capturedPhoto);
            return;
          }
        }
        await new Promise((resolve) => window.setTimeout(resolve, 160));
      }
    } catch (caught) {
      stopCamera();
      setState("mismatch");
      setStep("Verification could not be completed");
      const message = caught instanceof Error ? caught.message : "The face check could not be completed.";
      if (requireEmailOtp && verifiedToken && /email verification is missing or expired|challenge expired|already used/i.test(message)) {
        setVerifiedToken(""); setVerifiedDirection(""); setVerifiedExpiresAt(null);
        setOtpMessage("This face-check challenge has ended. Email a new secure code to try again.");
      }
      setError(/timeout starting video source|camera preview timed out/i.test(message)
        ? "The camera timed out before it could show a live frame. Close other camera apps, allow camera access for this site, and try again."
        : message);
    }
  }

  async function requestEmailCode() {
    if (!consent) { setError("Consent is required before requesting an email code."); return; }
    if (!profilePhotoAvailable) return;
    if (!navigator.mediaDevices?.getUserMedia) { setError("Live camera access needs a supported browser on HTTPS or localhost."); return; }
    stopCamera(); setState("idle"); setFaceDetected(false); setFaceAligned(false); setFaceMatchStatus("pending"); setBlinkDetected(false); setLeftTurnDetected(false); setRightTurnDetected(false); setLive(false); setPhotoPreview(""); setStep("Ready to start"); setVerifiedToken(""); setVerifiedDirection(""); setVerifiedExpiresAt(null); setVerifiedSecondsLeft(0); onReset();
    setOtpBusy(true); setError(""); setOtpMessage(""); setOtpCode("");
    try {
      const response = await fetch("/api/claims/face-verification-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start", consent: true, ...(localPreview ? { phone: registeredPhone || "" } : {}) }),
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) {
        const retryAfter = Number(result.retryAfterSeconds);
        if (response.status === 429 && retryAfter > 0) {
          setOtpCooldownExpiresAt(Date.now() + retryAfter * 1000);
          setOtpCooldownSecondsLeft(retryAfter);
        }
        if (typeof result.resendsRemaining === "number") setOtpResendsRemaining(result.resendsRemaining);
        throw new Error(result.error || "The protected verification email could not be sent.");
      }
      const expiresInSeconds = Number(result.expiresInSeconds) || 300;
      setOtpAttemptId(typeof result.attemptId === "string" ? result.attemptId : "");
      setOtpExpiresAt(Date.now() + expiresInSeconds * 1000);
      setOtpSecondsLeft(expiresInSeconds);
      setOtpSent(true);
      setOtpResendsRemaining(Math.max(0, Number(result.resendsRemaining ?? 3)));
      const cooldownSeconds = Number(result.cooldownSeconds) || 0;
      setOtpCooldownSecondsLeft(cooldownSeconds);
      setOtpCooldownExpiresAt(cooldownSeconds > 0 ? Date.now() + cooldownSeconds * 1000 : null);
      const destinationMessage = result.maskedEmail
        ? ` Sent to ${result.maskedEmail}.`
        : "";
      setOtpMessage(`${result.message || "A protected verification PDF was emailed."}${destinationMessage}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The protected verification email could not be sent.");
    } finally { setOtpBusy(false); }
  }

  async function retryLocalOtpNow() {
    setOtpBusy(true);
    setError("");
    try {
      const response = await fetch("/api/claims/face-verification-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "local-retry" }),
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The local OTP retry could not be prepared.");
      setOtpBusy(false);
      await requestEmailCode();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The local OTP retry could not be prepared.");
      setOtpBusy(false);
    }
  }

  async function verifyEmailCode() {
    if (!/^\d{6}$/.test(otpCode)) { setError("Enter all six digits from the protected PDF."); return; }
    if (otpSecondsLeft <= 0) { setError("This code has expired. Request a new one to continue."); return; }
    setOtpBusy(true); setError("");
    try {
      const response = await fetch("/api/claims/face-verification-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", code: otpCode, ...(otpAttemptId ? { attemptId: otpAttemptId } : {}) }),
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The code could not be verified.");
      setOtpSent(false);
      setOtpAttemptId("");
      setOtpExpiresAt(null);
      setOtpSecondsLeft(0);
      setOtpCode("");
      const token = String(result.verificationToken || "");
      const challengeDirection = String(result.challengeDirection || "");
      const validFor = Math.max(1, Number(result.verificationExpiresInSeconds) || 300);
      setVerifiedToken(token);
      setVerifiedDirection(challengeDirection);
      setVerifiedExpiresAt(Date.now() + validFor * 1000);
      setVerifiedSecondsLeft(validFor);
      setOtpMessage(result.confirmationEmailSent
        ? `Email code verified. A confirmation was emailed (Ref ${result.confirmationReference || "issued"}). Starting the live face check…`
        : "Email code verified. The confirmation email could not be delivered, but the live face check can continue.");
      await startCheck(token, challengeDirection);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The code could not be verified.");
    } finally { setOtpBusy(false); }
  }

  function reset() {
    stopCamera();
    setState("idle");
    setFaceDetected(false);
    setFaceAligned(false);
    setFaceMatchStatus("pending");
    setBlinkDetected(false);
    setLeftTurnDetected(false);
    setRightTurnDetected(false);
    setLive(false);
    setPhotoPreview("");
    setStep("Ready to start");
    setError("");
    setOtpCode("");
    setOtpAttemptId("");
    setOtpSent(false);
    setOtpMessage("");
    setOtpExpiresAt(null);
    setOtpSecondsLeft(0);
    setOtpCooldownExpiresAt(null);
    setOtpCooldownSecondsLeft(0);
    setOtpResendsRemaining(3);
    setVerifiedToken("");
    setVerifiedDirection("");
    setVerifiedExpiresAt(null);
    setVerifiedSecondsLeft(0);
    onReset();
  }

  const pdfPassword = (registeredPhone || "").replace(/\D/g, "").slice(-10);
  const maskedPdfPassword = pdfPassword.length === 10 ? `${"*".repeat(6)}${pdfPassword.slice(-4)}` : "registered mobile number";
  const [emailName, emailDomain] = (registeredEmail || "").split("@");
  const maskedRegisteredEmail = emailName && emailDomain
    ? `${emailName.slice(0, Math.min(2, emailName.length))}${"*".repeat(Math.max(4, emailName.length - 2))}@${emailDomain}`
    : "registered email address";

  return <section className="face-claim-check" aria-label="Live face check">
    <div className="face-check-heading"><span><ShieldCheck size={15} /> {localPreview ? "Local demo face check" : "Server verified face check"}</span><small>Required to continue</small></div>
    <div className="face-check-note">{localPreview ? "Center your face, follow the prompts, then blink once. This is a local preview only." : "Center your face, follow the prompts, then blink once. Foundly will match the capture with your profile photo."}</div>
    {!profilePhotoAvailable && <p className="face-photo-guidance">A saved profile photo is needed for the identity check. Add one from your profile to continue.</p>}
    <div className="face-camera-frame">
      <video ref={videoRef} autoPlay muted playsInline aria-label="Live camera preview" className={state === "scanning" || state === "loading" || state === "verifying" ? "is-scanning" : ""} />
      {state === "scanning" && <div className={`face-guide ${faceAligned ? "is-aligned" : "is-misaligned"}`} aria-hidden="true"><i className="face-guide-sweep" /><span>{faceAligned ? "Alignment good" : faceDetected ? step : "Place face inside circle"}</span></div>}
      {state === "matched" && photoPreview && <img className="face-claim-preview" src={photoPreview} alt="Captured receiver face for the handoff agreement" />}
      {(state === "idle" || state === "mismatch") && <div className="face-camera-placeholder"><Camera size={25} /><span>{state === "mismatch" ? "Face check stopped. Tap Try again below." : "Camera preview appears here when you start."}</span></div>}
      {state === "loading" && <div className="face-camera-placeholder"><LoaderCircle className="spin" size={22} /><span>{step}</span></div>}
      {(state === "scanning" || state === "verifying") && <span className="face-live-tag"><i /> {state === "verifying" ? "Server verification" : step}</span>}
    </div>
    <div className="face-check-signals">
      <span className={faceDetected && faceAligned ? "passed" : ""}><CheckCircle2 size={14} /> Face centered</span>
      <span className={leftTurnDetected && rightTurnDetected ? "passed" : ""}><CheckCircle2 size={14} /> Turn both ways</span>
      <span className={blinkDetected ? "passed" : ""}><CheckCircle2 size={14} /> Blink once</span>
      <span className={live ? "passed" : ""}><CheckCircle2 size={14} /> Live camera signal</span>
      <span className={faceMatchStatus === "matched" ? "passed" : faceMatchStatus === "invalid" ? "failed" : ""}><CheckCircle2 size={14} /> {faceMatchStatus === "matched" ? "Profile photo matched" : faceMatchStatus === "invalid" ? "Invalid match" : "Profile photo match"}</span>
    </div>
    {state !== "matched" && <p className="face-score">Follow the camera prompt: look forward, turn both ways, then blink once.</p>}
    {error && <p className="auth-error" role="alert">{otpCooldownSecondsLeft > 0 && /used the initial code and all three resends|OTP resend cooldown is active/i.test(error)
      ? `Resending is paused for ${String(Math.floor(otpCooldownSecondsLeft / 60)).padStart(2, "0")}:${String(otpCooldownSecondsLeft % 60).padStart(2, "0")}. No new email is sent during this pause; check Inbox, Spam, and Promotions for the last code.`
      : error}</p>}
        {localPreview && /two-hour cooldown/i.test(error) && <button type="button" className="button button-light face-check-button" onClick={() => void retryLocalOtpNow()} disabled={otpBusy || !consent}>
          {otpBusy ? <><LoaderCircle className="spin" size={14} /> Retrying email…</> : <><Mail size={14} /> Retry OTP now (local demo)</>}
        </button>}
    {state !== "matched" && <>
      <label className="consent-row required-consent face-consent"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} disabled={state === "loading" || state === "scanning" || state === "verifying"} /><span>{localPreview ? "I consent to the browser demo comparing my profile photo and live camera. The final preview capture is saved with this browser-only claim." : "I consent to sending five short camera frames to Foundly for server verification and storing the final matched capture encrypted in the claim agreement."}</span></label>
      {requireEmailOtp ? <>
        <p className="face-otp-destination"><Mail size={13} /><span>Secure code destination</span><strong>{maskedRegisteredEmail}</strong></p>
        {otpMessage && <p className="face-otp-status" role="status"><Mail size={14} /> {otpMessage}</p>}
        {otpSent && state === "idle" && <div className="face-otp-entry">
          <div className={`face-otp-countdown ${otpSecondsLeft <= 30 ? "urgent" : ""}`} role="timer" aria-live="off"><Clock3 size={13} /> Code expires in <strong>{String(Math.floor(otpSecondsLeft / 60)).padStart(2, "0")}:{String(otpSecondsLeft % 60).padStart(2, "0")}</strong></div>
          {otpSecondsLeft === 0 && <small className="face-otp-expired">This code has expired. Request a new one to continue.</small>}
          <label htmlFor="claim-face-otp">Six-digit code from the protected PDF</label>
          <input id="claim-face-otp" value={otpCode} onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" aria-label="Six-digit email verification code" />
          <div className="face-otp-actions">
            <button type="button" className="button button-primary" onClick={() => void verifyEmailCode()} disabled={otpBusy || otpCode.length !== 6 || otpSecondsLeft <= 0 || !consent}>{otpBusy ? <><LoaderCircle className="spin" size={14} /> Verifying…</> : <><ShieldCheck size={14} /> Verify &amp; start face check</>}</button>
            <button type="button" className="button button-quiet" onClick={() => void requestEmailCode()} disabled={otpBusy || !consent || otpCooldownSecondsLeft > 0}>{otpBusy ? "Sending…" : otpCooldownSecondsLeft > 0 ? `Wait ${String(Math.floor(otpCooldownSecondsLeft / 60)).padStart(2, "0")}:${String(otpCooldownSecondsLeft % 60).padStart(2, "0")}` : `Resend code${otpResendsRemaining > 0 ? ` · ${otpResendsRemaining} left` : ""}`}</button>
          </div>
          <small>{otpCooldownSecondsLeft > 0 ? "You have used the initial code and all three resends. You can resend when the two-minute cooldown ends." : `${otpResendsRemaining} resend${otpResendsRemaining === 1 ? "" : "s"} available before a two-minute cooldown.`}</small>
          <small>PDF password: <code>{maskedPdfPassword}</code>. Enter your 10-digit mobile number without the country calling code.</small>
        </div>}
        {!otpSent && verifiedToken && verifiedSecondsLeft > 0 && <button type="button" className="button button-light face-check-button" onClick={() => void startCheck(verifiedToken, verifiedDirection)} disabled={!consent || otpBusy || state === "loading" || state === "scanning" || state === "verifying" || !profilePhotoAvailable}>
          {state === "loading" || state === "scanning" || state === "verifying" ? <><LoaderCircle className="spin" size={14} /> {state === "loading" ? "Starting live check…" : step}</> : <><RotateCcw size={14} /> Try again without a new code</>}
        </button>}
        {!otpSent && !verifiedToken && <button type="button" className="button button-light face-check-button" onClick={() => void requestEmailCode()} disabled={!consent || otpBusy || otpCooldownSecondsLeft > 0 || state === "loading" || state === "scanning" || state === "verifying" || !profilePhotoAvailable}>
          {otpBusy ? <><LoaderCircle className="spin" size={14} /> Sending protected PDF…</> : otpCooldownSecondsLeft > 0
            ? <><Clock3 size={14} /> Resend available in {String(Math.floor(otpCooldownSecondsLeft / 60)).padStart(2, "0")}:{String(otpCooldownSecondsLeft % 60).padStart(2, "0")}</>
            : <><Mail size={14} /> Email secure code before face check</>}
        </button>}
      </> : <button type="button" className="button button-light face-check-button" onClick={() => void startCheck()} disabled={!consent || state === "loading" || state === "scanning" || state === "verifying" || !profilePhotoAvailable}>
        {state === "loading" || state === "scanning" || state === "verifying" ? <><LoaderCircle className="spin" size={14} /> {state === "loading" ? "Starting live check…" : state === "verifying" ? "Verifying on server…" : step}</> : <><Camera size={14} /> {state === "mismatch" ? "Try face check again" : "Start live face check"}</>}
      </button>}
    </>}
    {state === "matched" && <div className="face-success-line"><CheckCircle2 size={16} /> Profile photo matched<button type="button" onClick={reset}><RotateCcw size={12} /> Retake</button></div>}
  </section>;
}
