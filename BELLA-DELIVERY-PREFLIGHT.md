# Bella Preview delivery relay (non-production preflight)

This branch is a recovery runbook and transport test, not a release. Never merge the branch indiscriminately. The production feed and unrelated app folders must remain unchanged until an explicitly approved Bella release has passed verification.

## Prepare on any healthy authorized build host
1. Recover the previously approved signed Bella Preview APKs for each supported installed base and the signed target. Inspect APK version, package, signer, alignment, and SHA-256. Never substitute a key, downgrade, or rebuild merely to publish.
2. Use the existing Preview patch generator (checks6/make_patch.py) and channel encoder (qa122/channel.py or their current approved equivalents). Verify with the current Java Feed/Patch reader that each supported base reconstructs the exact target APK. Preserve the existing encrypted index format and update key. Feed encryption is not a privacy boundary against APK holders.
3. Create an owner-private, durable delivery checkpoint containing the encrypted .part files, encrypted coach.bella.rogpreview.index, supported base versions, target version, target APK SHA-256, and verification report. Keep signing credentials and raw APKs out of the public download repo. If ordinary binary backup is unavailable, create machine-readable text relay records using the already-textual encrypted parts, split into bounded lines with per-file byte lengths and SHA-256; validate byte-for-byte reassembly. The builder, not the owner, moves these files. This alternate input bridge is not yet end-to-end verified.

## Publish without terminal network access
GitHub's connected API can write encrypted UTF-8 blob contents directly. A real 699,088-byte existing encrypted part was fetched and re-submitted during preflight; its blob identity matched exactly. This needs no signing key or terminal.
1. Retrieve the private staged encrypted package; do not manufacture missing ciphertext. If retrieval fails or any base is unsupported, stop and keep the existing live index.
2. Fetch the live main branch commit and tree, then create encrypted UTF-8 blobs for every approved .part and the encrypted index. Verify the returned blob SHA against the intended Git blob hash and read back each blob byte for byte. Use a fresh staging ref or detached tree.
3. Create a new tree based on the latest main tree with only the approved files under bella-preview-v1/. Preserve all other files and retain existing encrypted parts needed by earlier clients.
4. Create a commit with the latest main head as parent; inspect its tree and verify the index and every referenced part exists and matches. Confirm all non-Bella paths match main, and that every supported signed-base reconstruction was verified on the prepared checkpoint.
5. After release approval, update main with the new commit using the original main head as expected SHA, non-force only. On a mismatch stop; re-read and revalidate, never force-overwrite.
6. Independently fetch the new production endpoint and compare all encrypted bytes. On phone, Check now should show the new version; verify download, Android Update prompt and retained data. Do not claim device success until confirmed.

No test publishes an index or signs an APK. If the execution host is down AND no verified, accessible staged package exists, no genuine update can be delivered until one becomes available. Do not instruct the owner to assemble ZIP files.

## Preflight
This isolated branch uses the unchanged live Bella part and index blobs, a separate runbook file, and a non-production ref. Main, Midnight Seven and existing update contents are not to be modified by the preflight.

## Automated staging relay implementation

Use BELLA-RELAY.js from this branch in tool orchestration on the healthy build host (not browser JavaScript and not Node). The script streams only approved encrypted channel files in bounded 32 KiB pieces through command results into the connected GitHub blob API, checks the expected Git blob SHA and byte-for-byte readback, verifies the complete staged tree, and moves only a fresh staging branch. It does not need terminal access to github.com and it never updates main. Thus once an encrypted package is staged, another conversation can finish publishing without the original host. Do not echo key material, raw APKs or local phone data. Do not create a stage for an unverified release.

Preflight evidence: 699,088 existing ciphertext bytes relayed in 22 pieces and written/read back via the real GitHub connector (identical blob SHA). Five negative tests rejected path traversal, truncation, non-base64 text, wrong blob SHA, and corrupted readback. JavaScript syntax and a mocked full healthy-host flow with actual prior-channel ciphertext and index (699,908 bytes) passed. The real command-to-connector bridge and Bella 16.3 payload were NOT exercised: the selected environment failed to start and the signed 16.3 package was not found in persistent storage. This is a staging implementation, not proof of a complete release or on-phone update.
