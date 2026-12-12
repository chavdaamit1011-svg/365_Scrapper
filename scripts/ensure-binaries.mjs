/**
 * Cross-Platform Binary Provisioner for The Scrapper
 * Automatically installs Linux binaries for Subfinder and Findomain when deploying on Render (Ubuntu/Linux)
 * On Windows, retains the local .exe binaries.
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const binDir = path.join(process.cwd(), 'bin');
if (!fs.existsSync(binDir)) {
  fs.mkdirSync(binDir, { recursive: true });
}

if (process.platform === 'linux') {
  const isArm64 = process.arch === 'arm64';
  console.log(`[ensure-binaries] Detected Linux (${process.arch}) environment. Ensuring Linux OSINT binaries...`);

  const subfinderUrl = isArm64
    ? 'https://github.com/projectdiscovery/subfinder/releases/download/v2.17.0/subfinder_2.17.0_linux_arm64.zip'
    : 'https://github.com/projectdiscovery/subfinder/releases/download/v2.17.0/subfinder_2.17.0_linux_amd64.zip';

  const findomainUrl = isArm64
    ? 'https://github.com/Findomain/Findomain/releases/download/11.0.0/findomain-aarch64-musl.zip'
    : 'https://github.com/Findomain/Findomain/releases/download/11.0.0/findomain-linux.zip';

  const subfinderPath = path.join(binDir, 'subfinder');
  if (!fs.existsSync(subfinderPath)) {
    console.log(`[ensure-binaries] Downloading subfinder v2.17.0 (${isArm64 ? 'Linux ARM64' : 'Linux AMD64'})...`);
    try {
      execSync(
        `curl -sL "${subfinderUrl}" -o /tmp/subfinder.zip && unzip -qo /tmp/subfinder.zip subfinder -d "${binDir}" && rm -f /tmp/subfinder.zip && chmod +x "${subfinderPath}"`,
        { stdio: 'inherit' }
      );
      console.log('[ensure-binaries] Subfinder Linux binary deployed successfully.');
    } catch (err) {
      console.warn('[ensure-binaries] Could not auto-download Subfinder:', err.message);
    }
  } else {
    try {
      fs.chmodSync(subfinderPath, 0o755);
    } catch {}
  }

  const findomainPath = path.join(binDir, 'findomain');
  if (!fs.existsSync(findomainPath)) {
    console.log(`[ensure-binaries] Downloading findomain v11.0.0 (${isArm64 ? 'Linux ARM64' : 'Linux AMD64'})...`);
    try {
      execSync(
        `curl -sL "${findomainUrl}" -o /tmp/findomain.zip && unzip -qo /tmp/findomain.zip findomain -d "${binDir}" && rm -f /tmp/findomain.zip && chmod +x "${findomainPath}"`,
        { stdio: 'inherit' }
      );
      console.log('[ensure-binaries] Findomain Linux binary deployed successfully.');
    } catch (err) {
      console.warn('[ensure-binaries] Could not auto-download Findomain:', err.message);
    }
  } else {
    try {
      fs.chmodSync(findomainPath, 0o755);
    } catch {}
  }
} else {
  console.log('[ensure-binaries] Windows environment detected. Using local Windows binaries (.exe).');
}
