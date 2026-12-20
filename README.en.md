# Phone OBS

[فارسی](README.md) · [Download](https://github.com/asalehkho/phone-obs/releases/latest) · [MIT license](LICENSE)

Use your phone's rear or front camera as a Browser Source in OBS Studio over a trusted local network. The app transmits video only. The phone needs a browser and no account.

## Install on Windows

1. Install [Node.js 24 LTS](https://nodejs.org/en/download) and [OBS Studio](https://obsproject.com/download).
2. Download **Source code (zip)** under Assets on the [latest release page](https://github.com/asalehkho/phone-obs/releases/latest). Extract the entire archive.
3. Double-click `install.cmd` once to download the dependencies. Then double-click `start.cmd` and open the [desktop panel](http://127.0.0.1:8765). Later, just run `start.cmd`. You can also run `npm ci --ignore-scripts` and `npm start` from the extracted directory.

## Connect your phone

1. Connect the phone and computer to the same trusted network. Ethernet and Wi-Fi can work together if both devices can reach each other.
2. A trusted HTTPS connection lets the mobile browser request camera access. On an iPhone, open **راه‌اندازی آیفون** in the desktop panel and scan the setup QR. In the downloaded profile details, compare the certificate name and the full SHA-256 fingerprint with the values on the computer before installing. Proceed only if both match. Then enable trust for that certificate in Settings → General → About → Certificate Trust Settings. See [Apple's certificate instructions](https://support.apple.com/en-us/102390). If your Android browser also requires a trusted certificate, install the same verified CA through the device's security settings.
3. Scan the main QR from the desktop panel and open it in your phone browser. Choose **پشت** (rear) or **سلفی** (front), tap **شروع ارسال** (start sending), and allow the camera. You can switch cameras during sending. Keep the page in the foreground. Rotate the phone to match your shot.
4. Drag **بکش داخل OBS** from the desktop panel into an OBS scene. You can also add a [Browser Source](https://obsproject.com/kb/browser-source) manually with `http://127.0.0.1:8765/obs` as its URL. Set the dimensions to 1920 × 1080 for landscape or 1080 × 1920 for portrait.
5. To stop the camera, tap **توقف ارسال**. To close the app, use the power button by Help in the desktop panel.

## Troubleshooting

- **Phone can't reach the site.** Use the current QR in the panel. Check guest Wi-Fi isolation and VPN settings. The site uses TCP ports 8443 for the camera page and 8787 for the public certificate download. Keep both ports on your LAN.
- **Camera permission is unavailable.** Open the HTTPS address in the browser and verify the certificate. Check the site's camera permission. If the computer's IP or certificate changed, remove the old profile and repeat iPhone setup.
- **OBS is blank.** Run the app first, verify that the phone is sending, and refresh the Browser Source in its properties. The receiver becomes transparent when sending stops.
- **Video stutters.** Try 720p or 480p. The choices cap resolution. Actual resolution and frame rate depend on the phone and Wi-Fi.

The OBS receiver and controls are only on the host computer. Devices on the same subnet can send while the input is unlocked. The app does not record camera video or request the microphone. Use the OBS Virtual Camera if another desktop app needs a webcam input.

## Development

Run `npm test` after installing the dependencies. See the [Persian maintainer guide](README.md#نگهداری) for browser tests and the read-only MCP tools. Report issues with your OBS version and device information at [GitHub Issues](https://github.com/asalehkho/phone-obs/issues).
