<div align="center">

# BaryoVPN

### Your connections. One place to manage them.

Save your connection profiles, choose one, and connect from a single Android app.

**[Download for newer Android phones](https://github.com/BARYOPRO/BaryoVPN-Android/releases/download/v3.3.2/BaryoVPN-3.3.2-arm64-v8a-release.apk)** · **[Not sure? Download Universal](https://github.com/BARYOPRO/BaryoVPN-Android/releases/download/v3.3.2/BaryoVPN-3.3.2-universal-release.apk)**

Version **3.3.2** · Android **7.0 or later** · **Five download options**

[Release notes](https://github.com/BARYOPRO/BaryoVPN-Android/releases/tag/v3.3.2)

</div>

---

## Choose your download

Start with the newer-phone option if you have a recent Android phone. If you do not know which version fits your device, choose **Universal**.

| Your device | Download |
|:---|:---|
| **Most newer Android phones** | [Download for newer phones](https://github.com/BARYOPRO/BaryoVPN-Android/releases/download/v3.3.2/BaryoVPN-3.3.2-arm64-v8a-release.apk) |
| **Older 32-bit Android devices** | [Download for older devices](https://github.com/BARYOPRO/BaryoVPN-Android/releases/download/v3.3.2/BaryoVPN-3.3.2-armeabi-v7a-release.apk) |
| **32-bit Intel Android devices** | [Download for 32-bit Intel devices](https://github.com/BARYOPRO/BaryoVPN-Android/releases/download/v3.3.2/BaryoVPN-3.3.2-x86-release.apk) |
| **64-bit Intel Android devices** | [Download for 64-bit Intel devices](https://github.com/BARYOPRO/BaryoVPN-Android/releases/download/v3.3.2/BaryoVPN-3.3.2-x86_64-release.apk) |
| **Universal — choose this if unsure** | [Download Universal](https://github.com/BARYOPRO/BaryoVPN-Android/releases/download/v3.3.2/BaryoVPN-3.3.2-universal-release.apk) |

Device-specific downloads are smaller because they only include what that device type needs. Universal combines all four device types in one larger download. Install only one version.

## Why we released this update

Version 3.3.2 makes server testing more trustworthy. A profile is marked reachable only when the selected connection reaches the configured check URL and receives the expected HTTP response.

Unreachable profiles no longer keep an old latency number. They are shown as unavailable with a clear red status, while responsive profiles use green for low latency and orange for higher latency.

Version 3.3.1 makes the server library easier to understand by separating manual configurations from subscription sources. Manual servers now have their own tab, while subscriptions have a dedicated tab with each source and its profiles grouped together.

The update keeps the app's existing connection, import, subscription, backup, QR, hotspot, proxy, share, test, refresh, and profile features. Nothing was removed.

### What changed

- **A new Servers workspace:** the page now has a clearer hierarchy, compact metrics, better source navigation, and a more focused profile list.
- **Clearer dialogs and cards:** ping results can be read without cramped text, confirmation buttons use the available width, and protocol names remain visible.
- **Separate Manual and Subscriptions tabs:** switch between individual configurations and subscription-managed profiles without mixing them.
- **Grouped subscription sources:** each subscription is shown as its own source, with its imported configurations displayed below it.
- **Professional profile cards:** status, latency, protocol, changes, protection, testing, and actions are easier to scan.
- **Clear empty states:** each tab explains what it needs and links directly to the right add flow.
- **Redesigned add flows:** manual import and subscription setup keep their own focused paths for links, files, QR codes, naming, refresh, policy, and schedule controls.
- **Preserved navigation:** existing profile selection and connection links continue to open the correct source and tab.
- **Five download choices:** choose a smaller device-specific file or Universal if you are unsure.

## What you can do with BaryoVPN

| Feature | What it helps you do |
|:---|:---|
| Add a manual connection | Import connection details from a link, file, or QR code. |
| Organize your profiles | Keep manual servers and subscription profiles clearly separated. |
| Connect from one place | Start or stop your connection from the app. |
| Check your status | See whether your connection is active. |
| Manage subscriptions | Refresh, rename, and organize supported connection sources. |
| Keep your data | Use backup and restore tools for your saved app information. |

You need your own valid connection details. The app download does not include a free VPN server.

## Get started

1. Choose one download from the table above.
2. Open the downloaded file on your Android device and follow the installation instructions. If asked, allow installation from the app you used to download it.
3. Open BaryoVPN and choose **Manual** or **Subscriptions** in Servers.
4. Add your connection details, then choose **Connect** and approve Android's VPN request.

### Updating an existing installation

If Android refuses to replace a previous installation, save your profiles and settings before removing the old app. Uninstalling can erase locally saved information.

### If a download will not install

Check that your device runs Android 7.0 or later. If you selected a device-specific download and it will not install, try Universal.

## Downloads only

This repository is the home for BaryoVPN app downloads and release notes. Source code, signing keys, passwords, and private project files are not published here.
