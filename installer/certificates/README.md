# Local HTTPS support for the Wholesale Manager PWA

This folder contains the tooling that produces the local TLS certificate used
by the shop server.

## Why a local certificate is needed

Browsers only allow service workers, offline caching and "install to home
screen" for PWA features when the page is served over a **secure context**:

- `https://` with a certificate the device trusts, or
- `http://localhost` (only applies to the machine running the server).

Because phones access the shop computer over the LAN (`http://192.168.x.x:3000`),
a trusted local certificate is required for the PWA to work offline on those
devices.

## Generating the certificate

On the shop computer (Windows 10/11):

```powershell
cd installer\certificates
.\generate-certificate.ps1 -Hosts localhost,127.0.0.1,192.168.1.10
```

Replace `192.168.1.10` with the actual static IP address of the shop computer.

The script produces:

| File                            | Purpose                                            |
| ------------------------------- | -------------------------------------------------- |
| `wholesale-manager.pfx`         | Server certificate used by the HTTPS listener       |
| `wholesale-manager.crt`         | Public certificate, distributed to the phones       |
| `wholesale-manager.key`         | Private key - never distribute this file            |

The script also trusts the certificate in the local machine store so the shop
computer can use `https://localhost:3000` itself.

## Installing the certificate on a phone

1. Copy `wholesale-manager.crt` to the phone (USB, Bluetooth or a shared folder).
2. **Android**: Settings -> Security -> Encryption & credentials -> Install a
   certificate -> CA certificate. Select the file and confirm the warning.
3. **iOS**: Install the profile, then enable it under
   Settings -> General -> About -> Certificate Trust Settings.

After trusting the certificate, open
`https://<server-ip>:3000` in the browser - it must load without a warning.

## Security note

The certificate is self-signed and therefore only protects against passive
sniffing on the local network; it does not authenticate the server to the
device. The shop Wi-Fi should use WPA2/WPA3 with a private password.

Private keys are excluded from version control by `.gitignore`.
