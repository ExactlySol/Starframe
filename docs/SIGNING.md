# Code signing policy

Starframe currently uses a self-signed Windows test certificate. Windows may warn about an unknown publisher. SignPath Foundation has not approved or signed these builds.

## Responsibilities

[ExactlySol](https://github.com/ExactlySol), the repository owner, is the maintainer, committer, reviewer of external contributions and release approver. Contributors outside that role must have their changes reviewed before merging. Release approval is manual. Access to the repository and signing service requires multi-factor authentication for team members.

## Release checks

1. Review the source commit, lockfiles, build scripts and [third-party licenses](NOTICE.md). Build the Windows x64 artifacts from the reviewed commit. See the [build guide](GUIDE.md).
2. Verify that both Windows files identify Starframe and use the release version. Sign only Starframe's own executable and installer. FFmpeg, FFprobe and upstream libraries retain their original signatures and licenses.
3. Verify the final installer against the detached update signature. Starframe checks the version and installer digest using its embedded public key. Keep the private key outside the repository and build artifacts.
4. Compare all uploaded asset hashes to the local release, review the release notes and obtain manual approval before publishing.

## Build verification

The [Windows verification workflow](../.github/workflows/verify-windows.yml) can be run manually from a reviewed ref. It checks dependency lockfiles and Windows product metadata, then archives unsigned candidates for review. It has read-only repository access, no signing credentials and no publication step. The current release is built locally. Future SignPath integration must verify the build origin, enforce product metadata and require explicit signing approval.

## Check a download

Download the file and SHA256SUMS.txt from the same [official release](https://github.com/ExactlySol/Starframe/releases). In PowerShell run the following command with your downloaded filename.

    Get-FileHash .\Starframe_1.1.2_x64-setup.exe -Algorithm SHA256

Compare the result with the matching line in SHA256SUMS.txt. A mismatch means you should stop. Matching hashes alone do not authenticate the publisher.

See the [privacy policy](PRIVACY.md) for local storage and external services. To uninstall, open Windows Settings, choose Apps, find Starframe and select Uninstall.
