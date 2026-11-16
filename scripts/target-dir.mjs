/**
 * Where Cargo puts what it builds for this checkout. Usually src-tauri/target, but this PC sends builds to another
 * drive (a git-ignored .cargo/config.toml beside the repository sets build.target-dir), so scripts ask Cargo instead
 * of assuming: `cargo metadata` answers with the target directory every setting included.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';

export function targetDir(root) {
  try {
    const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--no-deps'], { cwd: path.join(root, 'src-tauri'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    if (meta.target_directory) return meta.target_directory;
  } catch {
    // No cargo on the PATH: the usual place.
  }
  return path.join(root, 'src-tauri', 'target');
}
