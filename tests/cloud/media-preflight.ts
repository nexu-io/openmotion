import { spawnSync } from "node:child_process";
import { verificationBinaries } from "../../scripts/verify-export.ts";

const unavailable: string[] = [];
for (const [name, executable] of Object.entries(verificationBinaries())) {
  const result = spawnSync(executable, ["-version"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 10_000,
    killSignal: "SIGKILL",
  });
  if (result.error || result.status !== 0 || !result.stdout.startsWith(`${name} version `)) {
    unavailable.push(name);
  }
}

if (unavailable.length) {
  console.error(
    `Cloud tests require working media tools. Missing or unusable: ${unavailable.join(", ")}.\n` +
      "Install FFmpeg (macOS: brew install ffmpeg, Ubuntu: sudo apt-get install ffmpeg) " +
      "or set HYPERFRAMES_FFMPEG_PATH and HYPERFRAMES_FFPROBE_PATH to the executables.\n" +
      "If already installed, check for FFMPEG_PATH, FFPROBE_PATH or .tools/ffmpeg overrides " +
      "and run each selected executable with -version.",
  );
  process.exitCode = 1;
}
