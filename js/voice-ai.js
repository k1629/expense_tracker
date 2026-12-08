/**
 * Browser audio capture helpers for Firebase AI Logic multimodal voice entry.
 */

const PREFERRED_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus"
];

export function isAudioRecordingSupported() {
  return Boolean(
    typeof navigator !== "undefined" &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function" &&
      typeof window !== "undefined" &&
      typeof window.MediaRecorder === "function"
  );
}

function pickSupportedMimeType() {
  if (typeof window.MediaRecorder.isTypeSupported !== "function") return "";
  for (const mime of PREFERRED_MIME_TYPES) {
    if (window.MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "";
}

/**
 * Starts microphone recording and returns a controller with `stop()` -> Promise<{ blob, mimeType }>.
 * Automatically stops after `maxDurationMs` and always releases microphone tracks.
 * @param {{ maxDurationMs?: number, onAutoStop?: () => void }} [options]
 */
export async function startVoiceCapture({ maxDurationMs = 15000, onAutoStop } = {}) {
  if (!isAudioRecordingSupported()) {
    throw new Error("Microphone recording is not supported in this browser.");
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const chosenMime = pickSupportedMimeType();
  const recorderOptions = chosenMime
    ? { mimeType: chosenMime, audioBitsPerSecond: 16000 }
    : { audioBitsPerSecond: 16000 };
  let recorder;
  try {
    recorder = new window.MediaRecorder(stream, recorderOptions);
  } catch {
    recorder = chosenMime
      ? new window.MediaRecorder(stream, { mimeType: chosenMime })
      : new window.MediaRecorder(stream);
  }

  const chunks = [];
  let stopped = false;
  let timerId = null;

  const releaseTracks = () => {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // ignore track stop error
      }
    });
  };

  const resultPromise = new Promise((resolve, reject) => {
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data);
      }
    });

    recorder.addEventListener("error", () => {
      if (timerId) window.clearTimeout(timerId);
      releaseTracks();
      reject(new Error("Audio recording failed."));
    });

    recorder.addEventListener("stop", () => {
      if (timerId) window.clearTimeout(timerId);
      releaseTracks();
      const finalMime = recorder.mimeType || chosenMime || "audio/webm";
      const blob = new Blob(chunks, { type: finalMime });
      resolve({ blob, mimeType: finalMime.split(";")[0] });
    });
  });

  recorder.start(250);

  if (maxDurationMs > 0) {
    timerId = window.setTimeout(() => {
      if (!stopped && recorder.state !== "inactive") {
        stopped = true;
        recorder.stop();
        if (typeof onAutoStop === "function") onAutoStop();
      }
    }, maxDurationMs);
  }

  return {
    stop() {
      if (!stopped && recorder.state !== "inactive") {
        stopped = true;
        recorder.stop();
      }
      return resultPromise;
    },
    cancel() {
      if (timerId) window.clearTimeout(timerId);
      stopped = true;
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      releaseTracks();
    }
  };
}

/**
 * Converts a Blob into a base64 string (without the data:... prefix).
 * @param {Blob} blob
 * @returns {Promise<string>}
 */
export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Failed to read recorded audio."));
    reader.readAsDataURL(blob);
  });
}
