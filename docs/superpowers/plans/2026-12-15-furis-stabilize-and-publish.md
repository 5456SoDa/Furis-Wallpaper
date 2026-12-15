# Furis 0.3.1 — Stabilize, Test, Publish to GitHub Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** แก้บั๊ก/ช่องโหว่ทั้งหมดจาก audit 2026-12-15, ทำแบรนด์และเอกสารให้เป็น Furis 0.3.1, ทดสอบครบ, push ขึ้น `https://github.com/5456SoDa/Furis-Wallpaper` พร้อมหน้า repo ที่ดูดี แล้วลบไฟล์ที่ไม่มีประโยชน์ในเครื่อง

**Architecture:** คงสถาปัตยกรรมสองโปรเซสเดิม (Tauri v2 manager `src-tauri` + Rust daemon `crates/iris-daemon`) ไม่เพิ่ม dependency ใหม่ งานแบ่งเป็น 4 กลุ่ม: (1) P0 correctness/security, (2) P1 performance/UX, (3) ลบโค้ดตาย + เปลี่ยนชื่อเป็น Furis + เอกสาร/GitHub, (4) ทดสอบและ cleanup หลัง push

**Tech Stack:** Rust 1.85+ (edition 2021, `src-tauri` edition 2024), wgpu 23, Tauri v2, React 19 + TypeScript 7 + Zustand + Tailwind v4, Bun (frontend build/test), SQLite (`rusqlite` bundled), GitHub Actions, NSIS

**Spec:** `docs/audits/2026-12-15-audit.md` (รหัส `F1`–`F20` ในแผนอ้างถึงเอกสารนี้)

## Global Constraints

- ห้ามแก้ Tauri `identifier` (`com.ayoubzulfiqar.iris`) — รักษาการ upgrade และโฟลเดอร์ state `%LOCALAPPDATA%\iris` / `~/.local/share/iris` (`furis.db`)
- ห้ามเปลี่ยน GNOME extension UUID `iris-wallpaper@iris` — เปลี่ยนได้แค่ชื่อที่แสดง/คำอธิบาย/`url`/`version` (bump เป็น 6)
- `unsafe_code = "forbid"` ใน `iris-core`, `iris-daemon`, `iris-render` — ห้ามเพิ่ม `unsafe`
- ไม่เพิ่ม crate/npm dependency ใหม่ (ใช้ `image`, `sha2`, `hex`, `rusqlite` ที่มีอยู่)
- ชื่อผลิตภัณฑ์ที่ผู้ใช้เห็นทุกที่คือ **Furis**; canonical repo URL คือ `https://github.com/5456SoDa/Furis-Wallpaper`
- เวอร์ชันต้องตรงกันทั้งสามไฟล์ก่อน tag: `Cargo.toml` (`[workspace.package] version`), `package.json`, `src-tauri/tauri.conf.json` = `0.3.1`
- หนึ่ง task = หนึ่ง commit; ห้าม commit `dist-test/`, `.workbuddy-ai/`, `target/`, `src-tauri/binaries/`, `node_modules/`
- ข้อความใน repo เป็นภาษาอังกฤษ; README มีภาษาอังกฤษเป็นหลัก + ส่วนสรุปภาษาไทยท้ายไฟล์
- รันคำสั่ง Cargo ทีละคำสั่ง; ใช้ `--offline` ถ้า crate cache ครบ (ถ้าไม่ครบให้รันโดยไม่ใส่ `--offline` หนึ่งครั้ง)
- เครื่องนี้ไม่มี `bun` ใน PATH: ใช้ `node node_modules/typescript/bin/tsc --noEmit` และ `node node_modules/vite/bin/vite.js build` แทนได้; สำหรับเทสต์ frontend ใช้ `npx --yes bun@1 test`

## Review Focus

1. **เปลี่ยนภาพนิ่งบนจอเดิมจากความละเอียดหนึ่งไปอีกความละเอียดหนึ่ง** — ต้องไม่ crash และภาพใหม่ต้องแสดงเต็ม (เทสต์ใน Task 2 + manual smoke Task 18)
2. **เปิดไฟล์ภาพ/GIF ที่ header ระบุขนาดใหญ่ผิดปกติ (decompression bomb)** — daemon ต้องปฏิเสธทันทีไม่ allocate (เทสต์ใน Task 3)
3. **อัปเกรดเครื่องที่มี `settings.json` เก่าอยู่** — ค่าที่ผู้ใช้แก้หลังอัปเกรดต้องไม่ถูกเขียนทับทุกครั้งที่เปิด (เทสต์ใน Task 4)
4. **รันบน Linux โดยไม่มี `XDG_RUNTIME_DIR`** — socket ต้องอยู่ในโฟลเดอร์ส่วนตัว 0700 และไม่ chmod `/tmp` (เทสต์ใน Task 6)
5. **Push tag `v0.3.1` แล้ว CI ต้องหาไฟล์ artifact เจอ** — path ใน workflow ต้องตรงกับชื่อ binary ใหม่ `furis` / `furis-daemon` (ตรวจใน Task 16 + 18)

## Skill Usage Plan (ใช้ skill ไหน ตอนไหน)

### ตารางสรุป

| จุดในแผน | Skill | เรียกเมื่อไหร่ | ผลลัพธ์ที่ต้องได้ |
|---|---|---|---|
| ก่อนเริ่ม (ทำแล้ว) | `ponytail-audit` | ตรวจ repo รอบแรก | spec F1–F20 (`docs/audits/2026-12-15-audit.md`) |
| ก่อนเริ่ม (ทำแล้ว) | `writing-plans` | เขียนแผนนี้ | ไฟล์แผน 19 tasks |
| ก่อนเริ่ม (optional) | `grill-me` | ผู้ใช้เรียกเองเท่านั้น ถ้าอยากซักแผนให้คมก่อนลงมือ | คำถาม/จุดที่ยังคลุมเครือในแผน |
| เริ่ม execution | `executing-plans` (Native) หรือ `subagent-driven-development` (Subagent) | ทันทีที่เลือกวิธีทำ | ทำตาม task ทีละข้อ, 1 task = 1 commit |
| เริ่ม execution (ถ้า Subagent) | `using-git-worktrees` + `dispatching-parallel-agents` | ก่อน spawn subagent; ใช้ `dispatching-parallel-agents` เฉพาะ Task 17 ที่แยกไฟล์เอกสารอิสระ | worktree แยก, ไม่ชนไฟล์กัน |
| Tasks 2–14 (ทุก task ที่แตะโค้ด) | `test-driven-development` | ก่อน Step 1 ของทุก task | เขียนเทสต์ก่อนแก้ → เห็น fail → แก้ → เห็น pass |
| ทุกครั้งที่เทสต์/lint ไม่ผ่านหรือเจอ behavior แปลก | `systematic-debugging` | ทันทีที่เจอ failure ที่คาดไม่ถึง (เช่น wgpu validation, MF decode บน Windows, สิทธิ์ socket บน Linux) | หา root cause ก่อนแก้ ห้ามเดา/comment เทสต์ทิ้ง |
| Tasks 11, 12, 15 (UI/a11y) | `ui-ux-pro-max` | ก่อนลงมือแก้ UI | ยืนยันกฎ Modal Dialog Focus, focus ring, reduced motion, label/aria (อ้างอิงที่ใช้แล้วใน audit) |
| Tasks 15, 16 (ลบโค้ดตาย / rename) | `ponytail` | ก่อนเริ่มแก้ | การเปลี่ยนแปลงที่เล็กที่สุด ไม่แตะสิ่งที่อยู่นอกขอบเขต task |
| Task 1 หรือก่อน Task 18 (ครั้งเดียว) | `ponytail-debt` | สแกน `shortcut:`/`ponytail:` comment ทั้ง repo | debt ledger สั้น ๆ (ถ้ามี) ใส่ใน CHANGELOG หรือสรุปท้ายงาน |
| หลังจบกลุ่ม P0 (หลัง Task 7) และก่อน push (Task 18) | `code-review` | review diff เทียบ base `9f2bffc` | รายงาน Standards + Spec ว่าผ่านหรือมีจุดต้องแก้ |
| หลังจบกลุ่ม P0 และก่อน push | `ponytail-review` | ตรวจ change เดียวกันแบบอ่านโค้ดที่เกี่ยวข้อง | findings ด้าน correctness/safety/load/test/perf/lean |
| หลัง Task 7, 14, 16 และก่อน merge/push | `requesting-code-review` | ขอ review เมื่อ task ใหญ่เสร็จ | checklist งานตรงตาม requirement |
| เมื่อได้ feedback จาก review | `receiving-code-review` | ก่อนแก้ตามทุกข้อ | ตรวจความถูกต้องของ feedback ก่อนเชื่อ แล้วแก้/ตอบเป็นรายข้อ |
| Task 17 (README/CHANGELOG/docs/GitHub copy) | `unslop` | หลังร่างข้อความเสร็จ ก่อน commit | ข้อความไม่มี AI tell อ่านเป็นธรรมชาติ |
| Task 17 (banner/social preview) — optional | `frontend-design` | ตอนออกแบบ `banner.svg` / `social-preview.png` | แนวภาพที่ตั้งใจ ไม่ดูเป็น template สำเร็จรูป |
| ก่อน commit/push ทุกจุดสำคัญ และก่อนบอกว่างานเสร็จ | `verification-before-completion` | ก่อน Task 18 Steps 1–4, ก่อนจบ Task 19 | รันคำสั่งจริงและอ้างผลจริงเท่านั้น |
| Task 18 หลัง push/tag | `finishing-a-development-branch` | หลัง push สำเร็จ | checklist ปิดงาน (ไม่มีไฟล์ค้าง, remote ตรง, release ครบ) |
| Task 19 หลังลบไฟล์ | `ponytail-audit` | ตรวจซ้ำครั้งสุดท้าย | ยืนยัน F1–F16 ปิดครบ ไม่มีไฟล์อ้างอิงที่ถูกลบ |
| เฉพาะกรณี subagent ทำงานพลาด/วนซ้ำ | `agent-introspection-debugging` | เมื่อ agent แก้ไม่จบหรือทำผิดซ้ำ | บันทึกสาเหตุและแก้ที่ต้นเหตุ |

### ลำดับการเรียกแบบสั้น (ตามเวลา)

1. **Task 1:** `executing-plans` (หรือ `subagent-driven-development`) → (optional) `ponytail-debt`
2. **Task 2–14:** `test-driven-development` ทุก task; เจอปัญหายาก → `systematic-debugging`; Task 11/12 → `ui-ux-pro-max`
3. **หลัง Task 7:** `code-review` + `ponytail-review` + `requesting-code-review` → ถ้ามี feedback ใช้ `receiving-code-review` แก้แล้ว commit เพิ่ม
4. **Task 15–16:** `ponytail` → เสร็จแล้ว `requesting-code-review`
5. **Task 17:** ร่างข้อความ → `unslop` → (optional) `frontend-design` สำหรับ banner
6. **Task 18:** `verification-before-completion` → push → `finishing-a-development-branch` → tag `v0.3.1`
7. **Task 19:** ขอ confirm → ลบไฟล์ → `verification-before-completion` → `ponytail-audit` ปิดงาน

### Skill ที่ไม่ต้องใช้ในแผนนี้ (กันเสียเวลา)

`desktop-electron` (แอปนี้เป็น Tauri ไม่ใช่ Electron), `rust-anything` (ไม่ใช่งาน port ภาษา), `python-patterns`, `taste`, `workbuddy-*`/`tencent-*`/`weixinpay-*` (ไม่ใช่งานเอกสาร/จ่ายเงิน), `geo-map-compliance-guard`, `iwsdk-dev`, `mini-program-development`, `cloud-service`, `发布为应用`, `playwright-cli`/`agent-browser` (smoke test เป็น desktop app ไม่ใช่เว็บ), `zcode-delegate`, `ponytail-task-to-pr` (ไม่ใช้ PR flow — push ตรง `main` ตามที่ผู้ใช้ขอ), `writing-skills`, `skill-creator`, `brainstorming` (มี spec/แผนแล้ว)

---

### Task 1: Audit spec + gitignore

**Skill:** `executing-plans` (หรือ `subagent-driven-development` ถ้าเลือกแบบ subagent) · (optional) `ponytail-debt`

**Files:**
- Verify: `docs/audits/2026-12-15-audit.md` (มีอยู่แล้ว)
- Modify: `.gitignore`

**Interfaces:**
- Consumes: ไม่มี
- Produces: ไม่มี (ไฟล์เอกสาร)

- [ ] **Step 1: เพิ่ม entry ใน `.gitignore`**

ต่อท้ายไฟล์ `.gitignore`:

```gitignore
# Local test installers and agent workspace data (never committed).
/dist-test/
/.workbuddy-ai/
```

- [ ] **Step 2: ตรวจว่า ignore ทำงาน**

Run: `git status --short`
Expected: ไม่มี `dist-test/` และ `.workbuddy-ai/` ในรายการ (เหลือแค่ `docs/audits/` และ `docs/superpowers/`)

- [ ] **Step 3: Commit**

```bash
git add .gitignore docs/audits/2026-12-15-audit.md docs/superpowers/plans/2026-12-15-furis-stabilize-and-publish.md
git commit -m "docs: add 2026-12-15 audit spec, implementation plan, and ignore local artifacts"
```

---

### Task 2: Fix RGBA texture reuse bug (F1)

**Skill:** `test-driven-development` (ถ้าเทสต์/พฤติกรรมไม่เป็นไปตามคาด → `systematic-debugging`)

**Files:**
- Modify: `crates/iris-render/src/surface.rs:247-292` (upload/upload_rgba) + เพิ่ม `#[cfg(test)] mod tests` ท้ายไฟล์
- Test: `crates/iris-render/src/surface.rs` (`mod tests`)

**Interfaces:**
- Consumes: `PictureSize` enum (`surface.rs:49-52`)
- Produces: `fn rgba_picture_matches(picture: &PictureSize, width: u32, height: u32) -> bool` (private)

- [ ] **Step 1: เขียนเทสต์ที่ยังไม่ผ่าน**

ท้าย `crates/iris-render/src/surface.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::{rgba_picture_matches, PictureSize};

    #[test]
    fn rgba_upload_reallocates_when_size_changes() {
        let placeholder = PictureSize::Rgba { width: 1, height: 1 };
        assert!(!rgba_picture_matches(&placeholder, 1920, 1080));
        let same = PictureSize::Rgba { width: 1920, height: 1080 };
        assert!(rgba_picture_matches(&same, 1920, 1080));
        let yuv = PictureSize::Yuv { width: 1920, height: 1080, mode: 0.0 };
        assert!(!rgba_picture_matches(&yuv, 1920, 1080));
    }
}
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้ม**

Run: `cargo test --offline -p iris-render rgba_upload_reallocates`
Expected: FAIL — `cannot find function rgba_picture_matches`

- [ ] **Step 3: แก้ implementation**

ใน `surface.rs` เพิ่มฟังก์ชัน:

```rust
fn rgba_picture_matches(picture: &PictureSize, width: u32, height: u32) -> bool {
    matches!(picture, PictureSize::Rgba { width: w, height: h } if *w == width && *h == height)
}
```

ใน `upload_rgba` เปลี่ยน `let same = matches!(...);` (บรรทัด 262-265) เป็น:

```rust
let same = rgba_picture_matches(&self.picture, width, height);
```

ลบ doc comment ซ้ำที่บรรทัด 247-248 ให้เหลือ `/// Upload a decoded RGBA picture. Reallocates the texture when the size changes.` บน `upload_rgba` และคง `/// Replace the sampled image. A size change allocates a new texture.` บน `upload`

- [ ] **Step 4: รันเทสต์ให้ผ่าน**

Run: `cargo test --offline -p iris-render`
Expected: PASS ทุกเทสต์ (9 tests)

- [ ] **Step 5: Commit**

```bash
git add crates/iris-render/src/surface.rs
git commit -m "fix(render): reallocate RGBA texture when image size changes"
```

---

### Task 3: Decode limits for engine image/GIF loaders (F2)

**Skill:** `test-driven-development`

**Files:**
- Modify: `crates/iris-daemon/src/load.rs` (`load_image_file` :137-153, `decode_memory` :351-354) + tests ท้ายไฟล์
- Modify: `crates/iris-video/src/gif_player.rs` (`open` :39-82) + tests ท้ายไฟล์

**Interfaces:**
- Consumes: `MAX_FILE_BYTES = 256 MiB`, `MAX_DIMENSION = 16_384` (`load.rs:38-39`)
- Produces:
  - `load.rs`: `fn engine_limits() -> image::Limits`, `fn decode_memory(bytes: &[u8]) -> Result<DecodedTexture, Error>` (signature เดิม)
  - `gif_player.rs`: `const MAX_GIF_FRAMES: usize = 600;`, `const MAX_GIF_TOTAL_BYTES: usize = 512 * 1024 * 1024;`, `fn gif_frame_budget_ok(count: usize, total_bytes: usize) -> bool`

- [ ] **Step 1: เขียนเทสต์ load.rs ที่ยังไม่ผ่าน**

ใน `mod tests` ของ `crates/iris-daemon/src/load.rs` (ใช้เทคนิคเดียวกับ `commands.rs:1358` — สร้าง PNG header 60000×60000):

```rust
#[test]
fn huge_header_png_is_rejected_before_allocating() {
    // PNG signature + IHDR chunk claiming 60000x60000.
    let mut png = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
    let mut chunk = |kind: &[u8; 4], data: &[u8]| {
        png.extend_from_slice(&(data.len() as u32).to_be_bytes());
        png.extend_from_slice(kind);
        png.extend_from_slice(data);
        png.extend_from_slice(&[0, 0, 0, 0]); // CRC not checked before limits
    };
    let mut ihdr = Vec::new();
    ihdr.extend_from_slice(&60_000u32.to_be_bytes());
    ihdr.extend_from_slice(&60_000u32.to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
    chunk(b"IHDR", &ihdr);
    assert!(decode_memory(&png).is_err());

    let dir = std::env::temp_dir().join(format!("iris-load-test-{}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("dir");
    let path = dir.join("bomb.png");
    std::fs::write(&path, &png).expect("write");
    assert!(load_image_file(&path).is_err());
    let _ = std::fs::remove_dir_all(&dir);
}
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้ม**

Run: `cargo test --offline -p lumora-daemon huge_header_png_is_rejected`
Expected: FAIL — decode พยายาม allocate แล้ว error คนละแบบ/panic จาก memory limit (ถ้าเครื่องมี RAM พออาจได้ error "dimensions outside" หลัง decode — ให้ถือว่า FAIL เพราะไม่ผ่าน limits)

- [ ] **Step 3: แก้ implementation**

ใน `load.rs`:

```rust
fn engine_limits() -> image::Limits {
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(MAX_FILE_BYTES);
    limits.max_image_width = Some(MAX_DIMENSION);
    limits.max_image_height = Some(MAX_DIMENSION);
    limits
}
```

`load_image_file`: สร้าง reader แล้ว `reader.limits(engine_limits());` ก่อน `reader.decode()`
`decode_memory`: เปลี่ยนเป็น

```rust
fn decode_memory(bytes: &[u8]) -> Result<DecodedTexture, Error> {
    let mut reader = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|err| Error::Image(err.to_string()))?;
    reader.limits(engine_limits());
    let image = reader.decode().map_err(|err| Error::Image(err.to_string()))?;
    decoded_from_dynamic(image)
}
```

- [ ] **Step 4: เขียนเทสต์ gif_player.rs ที่ยังไม่ผ่าน**

ท้าย `crates/iris-video/src/gif_player.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gif_frame_budget_caps_frames_and_bytes() {
        assert!(gif_frame_budget_ok(600, 600 * 1024));
        assert!(!gif_frame_budget_ok(601, 1024));
        assert!(!gif_frame_budget_ok(1, MAX_GIF_TOTAL_BYTES + 1));
    }

    #[test]
    fn small_gif_still_opens() {
        let path = std::env::temp_dir().join(format!("iris-gif-{}.gif", std::process::id()));
        let mut bytes = Vec::new();
        {
            let mut enc = image::codecs::gif::GifEncoder::new(&mut bytes);
            let frame = image::RgbaImage::from_pixel(2, 2, image::Rgba([255, 0, 0, 255]));
            enc.encode_frame(image::Frame::new(frame)).expect("encode");
        }
        std::fs::write(&path, &bytes).expect("write");
        let player = GifPlayer::open(&path).expect("open");
        assert_eq!(player.frame_count(), 1);
        let _ = std::fs::remove_file(&path);
    }
}
```

- [ ] **Step 5: รันเทสต์ gif ให้เห็นว่าล้ม**

Run: `cargo test --offline -p iris-video gif_frame_budget`
Expected: FAIL — `cannot find function gif_frame_budget_ok`

- [ ] **Step 6: แก้ gif_player.rs**

เพิ่ม const และ helper:

```rust
const MAX_GIF_FRAMES: usize = 600;
const MAX_GIF_TOTAL_BYTES: usize = 512 * 1024 * 1024;

fn gif_frame_budget_ok(count: usize, total_bytes: usize) -> bool {
    count <= MAX_GIF_FRAMES && total_bytes <= MAX_GIF_TOTAL_BYTES
}
```

ใน `open`:
- หลัง `let decoder = GifDecoder::new(reader)...` เปลี่ยนเป็น `let mut decoder = ...;` แล้ว `decoder.set_limits({ let mut l = image::Limits::default(); l.max_alloc = Some(256 * 1024 * 1024); l.max_image_width = Some(16_384); l.max_image_height = Some(16_384); l })?;`
- หลังอ่าน `(width, height)`: `if width > 16_384 || height > 16_384 { return Err(Error::open(path, "GIF is larger than 16384 px")); }`
- ก่อน `frames.push(...)`: คำนวณ `let total = total_bytes + buffer.as_raw().len(); if !gif_frame_budget_ok(frames.len() + 1, total) { return Err(Error::open(path, "GIF is too large to decode")); } total_bytes = total;` (ประกาศ `let mut total_bytes = 0usize;` ก่อน loop)

- [ ] **Step 7: รันเทสต์ให้ผ่าน**

Run: `cargo test --offline --lib -p lumora-daemon -p iris-video`
Expected: PASS ทั้งหมด

- [ ] **Step 8: Commit**

```bash
git add crates/iris-daemon/src/load.rs crates/iris-video/src/gif_player.rs
git commit -m "fix(engine): cap image and GIF decode allocations"
```

---

### Task 4: One-time legacy settings migration (F3)

**Skill:** `test-driven-development`

**Files:**
- Modify: `src-tauri/src/store.rs:227-256` (`migrate_legacy`) + tests ใน `store.rs`

**Interfaces:**
- Consumes: ตาราง `app_meta (key, value)` (มีใน `SCHEMA`)
- Produces: `fn legacy_settings_migrated(conn: &Connection) -> bool`, `fn mark_legacy_settings_migrated(conn: &Connection)`

- [ ] **Step 1: เขียนเทสต์ที่ยังไม่ผ่าน** (ใน `mod tests` ของ `store.rs`)

```rust
#[test]
fn legacy_settings_json_is_applied_once() {
    let path = scratch("legacy-json");
    let dir = path.parent().expect("dir");
    std::fs::write(dir.join("settings.json"), r#"{"language":"th","volume":0.25}"#).expect("legacy");
    let conn = open_store(&path).expect("open");
    let first = load_settings_blocking(&conn).expect("load");
    assert_eq!(first.language, "th");
    assert_eq!(first.volume, 0.25);

    let mut changed = first.clone();
    changed.language = "en".to_owned();
    changed.volume = 0.9;
    save_settings_blocking(&conn, &changed).expect("save");
    drop(conn);

    let conn = open_store(&path).expect("reopen");
    let second = load_settings_blocking(&conn).expect("load again");
    assert_eq!(second.language, "en");
    assert_eq!(second.volume, 0.9);
    let _ = std::fs::remove_dir_all(dir);
}
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้ม**

Run: `cargo test --offline -p lumora --lib legacy_settings_json_is_applied_once`
Expected: FAIL — `second.language` เป็น `"th"` (ถูกเขียนทับ)

- [ ] **Step 3: แก้ implementation**

ใน `store.rs`:

```rust
fn legacy_settings_migrated(conn: &Connection) -> bool {
    conn.query_row(
        "SELECT COUNT(*) FROM app_meta WHERE key = 'legacy_settings_v1'",
        [],
        |row| row.get::<_, i64>(0),
    )
    .unwrap_or(0)
        > 0
}

fn mark_legacy_settings_migrated(conn: &Connection) {
    let _ = conn.execute(
        "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('legacy_settings_v1', '1')",
        [],
    );
}
```

ใน `migrate_legacy`: ครอบส่วน `let legacy = dir.join("settings.json"); ...` ด้วย `if !legacy_settings_migrated(conn) { ... mark_legacy_settings_migrated(conn); }` (ถ้าไฟล์ไม่มีก็ mark เช่นกัน เพื่อไม่ต้องเช็กซ้ำ)

- [ ] **Step 4: รันเทสต์ให้ผ่าน**

Run: `cargo test --offline -p lumora --lib store::`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/store.rs
git commit -m "fix(store): apply legacy settings.json migration only once"
```

---

### Task 5: Shared `state_dir()` in iris-core (F6)

**Skill:** `test-driven-development`

**Files:**
- Create: `crates/iris-core/src/paths.rs`
- Modify: `crates/iris-core/src/lib.rs` (เพิ่ม `mod paths; pub use paths::{state_dir, state_dir_from};`)
- Modify: `src-tauri/src/lib.rs:372-378` (ลบ `fn state_dir` แล้วเรียก `iris_core::state_dir()`)
- Modify: `crates/iris-daemon/src/app_windows.rs:2217-2229` (ลบ `fn state_dir` แล้วเรียก `iris_core::state_dir()`)
- Modify: `crates/iris-daemon/src/desktop_bg.rs:781-794` (ให้เรียก `iris_core::state_dir()`)

**Interfaces:**
- Consumes: `std::env::var_os`
- Produces:
  - `pub fn state_dir() -> PathBuf`
  - `pub fn state_dir_from(local_app_data: Option<&OsStr>, xdg_state_home: Option<&OsStr>, home: Option<&OsStr>) -> PathBuf`

- [ ] **Step 1: เขียนเทสต์ที่ยังไม่ผ่าน** (ใน `paths.rs` ท้ายไฟล์)

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsStr;

    #[test]
    fn xdg_state_home_wins_on_unix() {
        let dir = state_dir_from(None, Some(OsStr::new("/x/state")), Some(OsStr::new("/home/a")));
        assert_eq!(dir, PathBuf::from("/x/state/iris"));
    }

    #[test]
    fn home_fallback_is_local_state_not_relative() {
        let dir = state_dir_from(None, None, Some(OsStr::new("/home/a")));
        assert_eq!(dir, PathBuf::from("/home/a/.local/state/iris"));
    }

    #[test]
    fn windows_prefers_localappdata_over_xdg() {
        let dir = state_dir_from(
            Some(OsStr::new(r"C:\Users\a\AppData\Local")),
            Some(OsStr::new(r"C:\xdg")),
            Some(OsStr::new(r"C:\Users\a")),
        );
        assert_eq!(dir, PathBuf::from(r"C:\Users\a\AppData\Local").join("iris").join("state"));
    }
}
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้ม**

Run: `cargo test --offline -p iris-core state_dir`
Expected: FAIL — module/function ไม่มี

- [ ] **Step 3: สร้าง `paths.rs`**

```rust
//! User-level state directory shared by the manager and the daemon.

use std::ffi::OsStr;
use std::path::PathBuf;

/// Directory holding `active-wallpaper.json`, `original-wallpaper.txt`, and the Safe Mode marker.
pub fn state_dir() -> PathBuf {
    state_dir_from(
        std::env::var_os("LOCALAPPDATA").as_deref(),
        std::env::var_os("XDG_STATE_HOME").as_deref(),
        std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .as_deref(),
    )
}

pub fn state_dir_from(
    local_app_data: Option<&OsStr>,
    xdg_state_home: Option<&OsStr>,
    home: Option<&OsStr>,
) -> PathBuf {
    let non_empty = |v: Option<&OsStr>| v.filter(|s| !s.is_empty());
    #[cfg(windows)]
    if let Some(local) = non_empty(local_app_data) {
        return PathBuf::from(local).join("iris").join("state");
    }
    if let Some(xdg) = non_empty(xdg_state_home) {
        return PathBuf::from(xdg).join("iris");
    }
    if let Some(home) = non_empty(home) {
        return PathBuf::from(home).join(".local").join("state").join("iris");
    }
    std::env::temp_dir().join("iris")
}
```

(ใน `#[cfg(test)]` ของ Windows test `home_fallback_is_local_state_not_relative` ยังผ่านเพราะไม่ตั้ง `local_app_data`; ส่วน `xdg_state_home_wins_on_unix` ให้ใส่ `#[cfg(not(windows))]`)

- [ ] **Step 4: เปลี่ยนผู้เรียกทั้งสามที่**

- `src-tauri/src/lib.rs`: ลบ `fn state_dir()` ทั้งฟังก์ชัน แล้วเปลี่ยน `state_dir().join(...)` → `iris_core::state_dir().join(...)`
- `crates/iris-daemon/src/app_windows.rs`: ลบ `fn state_dir()` แล้วเปลี่ยน `state_dir().join(...)` → `iris_core::state_dir().join(...)`
- `crates/iris-daemon/src/desktop_bg.rs`: `fn state_dir()` คืน `iris_core::state_dir()` (ลบ body เดิม)

- [ ] **Step 5: รันเทสต์และ build ให้ผ่าน**

Run: `cargo test --offline -p iris-core state_dir`
Expected: PASS (3 tests)
Run: `cargo check --workspace --offline`
Expected: สำเร็จ

- [ ] **Step 6: Commit**

```bash
git add crates/iris-core/src/paths.rs crates/iris-core/src/lib.rs crates/iris-daemon/src/app_windows.rs crates/iris-daemon/src/desktop_bg.rs src-tauri/src/lib.rs
git commit -m "fix(core): share one state directory resolver across manager and daemon"
```

---

### Task 6: Private fallback socket directory (F7)

**Skill:** `test-driven-development`

**Files:**
- Modify: `crates/iris-core/src/config.rs:146-156` (`default_unix_socket`) + tests
- Modify: `crates/iris-daemon/src/app.rs:306-349` (`bind_listener`)

**Interfaces:**
- Consumes: `current_uid()` (`config.rs:174-178`)
- Produces: `fn fallback_socket_path(uid: u32) -> PathBuf` (private, config.rs), `fn parent_needs_restrict(parent: &Path) -> bool` (private, app.rs)

- [ ] **Step 1: เขียนเทสต์ที่ยังไม่ผ่าน**

ใน `config.rs` tests:

```rust
#[cfg(not(windows))]
#[test]
fn fallback_socket_lives_in_a_private_dir() {
    let path = fallback_socket_path(1000);
    assert_eq!(path, PathBuf::from("/tmp/iris-1000/iris.sock"));
    assert_eq!(path.parent().and_then(|p| p.file_name()), Some(OsStr::new("iris-1000")));
}
```

(เพิ่ม `use std::ffi::OsStr;` ใน test module)

ใน `app.rs` tests:

```rust
#[test]
fn only_an_iris_directory_is_tightened() {
    use super::parent_needs_restrict;
    use std::path::Path;
    assert!(parent_needs_restrict(Path::new("/run/user/1000/iris/iris.sock")));
    assert!(parent_needs_restrict(Path::new("/tmp/iris-1000/iris.sock")));
    assert!(!parent_needs_restrict(Path::new("/tmp/iris-1000.sock")));
}
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้ม**

Run: `cargo test --offline -p iris-core fallback_socket`
Run: `cargo test --offline -p lumora-daemon only_an_iris_directory`
Expected: FAIL — ฟังก์ชันไม่มี

- [ ] **Step 3: แก้ `config.rs`**

```rust
#[cfg(not(windows))]
fn default_unix_socket() -> PathBuf {
    if let Some(runtime) = std::env::var_os("XDG_RUNTIME_DIR") {
        let runtime = PathBuf::from(runtime);
        if !runtime.as_os_str().is_empty() {
            return runtime.join("iris").join("iris.sock");
        }
    }
    fallback_socket_path(current_uid().unwrap_or(0))
}

#[cfg(not(windows))]
fn fallback_socket_path(uid: u32) -> PathBuf {
    std::env::temp_dir().join(format!("iris-{uid}")).join("iris.sock")
}
```

- [ ] **Step 4: แก้ `app.rs` `bind_listener`**

เพิ่ม helper:

```rust
fn parent_needs_restrict(socket_path: &std::path::Path) -> bool {
    socket_path
        .parent()
        .and_then(|p| p.file_name())
        .is_some_and(|name| name == "iris")
}
```

ใน `bind_listener` แทนบล็อก chmod เดิม:

```rust
if let Some(parent) = path.parent() {
    if !parent.as_os_str().is_empty() {
        std::fs::create_dir_all(parent).map_err(|err| Error::Io(err.to_string()))?;
        if parent_needs_restrict(path) {
            let _ = std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o700));
        }
    }
}
```

- [ ] **Step 5: รันเทสต์ให้ผ่าน**

Run: `cargo test --offline -p iris-core`
Run: `cargo test --offline -p lumora-daemon`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add crates/iris-core/src/config.rs crates/iris-daemon/src/app.rs
git commit -m "fix(daemon): keep the fallback socket in a private per-user directory"
```

---

### Task 7: Shared playlist module + Linux SetAudio/playlist (F4)

**Skill:** `test-driven-development` · จบ task นี้แล้วเรียก `code-review` + `ponytail-review` + `requesting-code-review` (ปิดกลุ่ม P0)

**Files:**
- Create: `crates/iris-daemon/src/playlist.rs`
- Modify: `crates/iris-daemon/src/lib.rs` (เพิ่ม `mod playlist;`)
- Modify: `crates/iris-daemon/src/app_windows.rs:164-171,795-882` (ใช้ `PlaylistState` จาก module, `set_audio` ใช้ `effective_gain`)
- Modify: `crates/iris-daemon/src/app.rs` (เพิ่ม field `playlist`, dispatch arms, `set_audio`, `set_playlist`, `advance_playlist`, `playlist_status`, `playlist_step` ใน `apply_context`)
- Modify: `crates/iris-daemon/src/policy.rs` (เพิ่ม `effective_gain` + test)

**Interfaces:**
- Consumes: `iris_core::{playlist_next_index, PlaylistStatus, WallpaperConfig}`, `Instant`
- Produces:
  - `playlist.rs`:
    - `pub(crate) struct PlaylistState { pub items: Vec<WallpaperConfig>, pub interval_secs: u64, pub shuffle: bool, pub enabled: bool, pub current: Option<usize>, pub next_due: Option<Instant> }`
    - `pub fn new(items: Vec<WallpaperConfig>, interval_secs: u64, shuffle: bool, enabled: bool, previous_current: Option<usize>, now: Instant) -> Self`
    - `pub fn status(&self, now: Instant) -> PlaylistStatus`
    - `pub fn due(&self, now: Instant) -> bool`
    - `pub fn advance(&mut self, now: Instant, random_pick: impl Fn(usize) -> usize) -> Option<WallpaperConfig>`
  - `policy.rs`: `pub(crate) fn effective_gain(muted: bool, volume: f32) -> f32`

- [ ] **Step 1: เขียนเทสต์ playlist.rs ที่ยังไม่ผ่าน** (ท้าย `playlist.rs` ที่จะสร้าง)

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use iris_core::{MonitorTarget, Playback, ScaleMode, WallpaperSource};
    use std::path::PathBuf;

    fn item(id: &str) -> WallpaperConfig {
        WallpaperConfig {
            id: id.to_owned(),
            source: WallpaperSource::Image { path: PathBuf::from("a.png") },
            target: MonitorTarget::All,
            playback: Playback::default(),
            audio_reactive: false,
            volume: 1.0,
            fps_cap: None,
            scale: ScaleMode::Fill,
            pause_on_fullscreen: true,
            pause_on_game: true,
            react_to_mouse: true,
            battery_fps: Some(15),
            render_scale: 1.0,
            battery_static: false,
            gpu_preference: iris_core::GpuPreference::Auto,
        }
    }

    #[test]
    fn status_reports_seconds_until_next_advance() {
        let now = Instant::now();
        let state = PlaylistState::new(vec![item("a"), item("b")], 30, false, true, None, now);
        let status = state.status(now + Duration::from_secs(10));
        assert!(status.enabled);
        assert_eq!(status.count, 2);
        assert_eq!(status.next_in_secs, Some(20));
    }

    #[test]
    fn advance_cycles_in_order_and_resets_due() {
        let now = Instant::now();
        let mut state = PlaylistState::new(vec![item("a"), item("b")], 30, false, true, None, now);
        assert!(!state.due(now));
        assert!(state.due(now + Duration::from_secs(30)));
        let first = state.advance(now + Duration::from_secs(30), |_| 0).expect("first");
        assert_eq!(first.id, "a");
        assert_eq!(state.current, Some(0));
        let second = state.advance(now + Duration::from_secs(60), |_| 0).expect("second");
        assert_eq!(second.id, "b");
        assert_eq!(state.current, Some(1));
        let third = state.advance(now + Duration::from_secs(90), |_| 0).expect("third");
        assert_eq!(third.id, "a");
    }

    #[test]
    fn shuffle_never_repeats_the_current_item() {
        let now = Instant::now();
        let mut state = PlaylistState::new(vec![item("a"), item("b"), item("c")], 30, true, true, Some(1), now);
        let picked = state.advance(now + Duration::from_secs(30), |_| 1).expect("pick");
        assert_eq!(picked.id, "a");
        assert_ne!(state.current, Some(1));
    }

    #[test]
    fn disabled_playlist_has_no_due_time() {
        let now = Instant::now();
        let state = PlaylistState::new(vec![item("a")], 30, false, false, None, now);
        assert!(!state.due(now + Duration::from_secs(999)));
        assert_eq!(state.status(now).next_in_secs, None);
    }
}
```

- [ ] **Step 2: เขียนเทสต์ `effective_gain` ใน `policy.rs`**

```rust
#[test]
fn muted_wallpapers_get_zero_gain() {
    assert_eq!(effective_gain(true, 0.8), 0.0);
    assert_eq!(effective_gain(false, 0.8), 0.8);
    assert_eq!(effective_gain(false, 1.5), 1.0);
}
```

- [ ] **Step 3: รันเทสต์ให้เห็นว่าล้ม**

Run: `cargo test --offline -p lumora-daemon playlist::`
Run: `cargo test --offline -p lumora-daemon muted_wallpapers`
Expected: FAIL — module/function ไม่มี

- [ ] **Step 4: สร้าง `playlist.rs` และเพิ่ม `effective_gain`**

`playlist.rs`:

```rust
//! Daemon-owned rotation timer shared by the Linux and Windows frame loops.

use std::time::{Duration, Instant};

use iris_core::{playlist_next_index, PlaylistStatus, WallpaperConfig};

pub(crate) struct PlaylistState {
    pub items: Vec<WallpaperConfig>,
    pub interval_secs: u64,
    pub shuffle: bool,
    pub enabled: bool,
    pub current: Option<usize>,
    pub next_due: Option<Instant>,
}

impl PlaylistState {
    pub fn new(
        items: Vec<WallpaperConfig>,
        interval_secs: u64,
        shuffle: bool,
        enabled: bool,
        previous_current: Option<usize>,
        now: Instant,
    ) -> Self {
        let current = previous_current.filter(|index| *index < items.len());
        let next_due = if enabled && !items.is_empty() {
            Some(now + Duration::from_secs(interval_secs.max(1)))
        } else {
            None
        };
        Self { items, interval_secs, shuffle, enabled, current, next_due }
    }

    pub fn status(&self, now: Instant) -> PlaylistStatus {
        PlaylistStatus {
            enabled: self.enabled && !self.items.is_empty(),
            count: self.items.len(),
            current_index: self.current,
            current_id: self.current.and_then(|index| self.items.get(index)).map(|c| c.id.clone()),
            next_in_secs: match (self.enabled, self.next_due) {
                (true, Some(due)) => Some(due.saturating_duration_since(now).as_secs()),
                _ => None,
            },
            interval_secs: self.interval_secs,
        }
    }

    pub fn due(&self, now: Instant) -> bool {
        self.enabled && self.next_due.is_some_and(|due| now >= due)
    }

    pub fn advance(&mut self, now: Instant, random_pick: impl Fn(usize) -> usize) -> Option<WallpaperConfig> {
        if self.items.is_empty() {
            return None;
        }
        let index = playlist_next_index(self.items.len(), self.current, self.shuffle, random_pick)?;
        self.current = Some(index);
        self.next_due = if self.enabled {
            Some(now + Duration::from_secs(self.interval_secs.max(1)))
        } else {
            None
        };
        self.items.get(index).cloned()
    }
}
```

ใน `policy.rs`:

```rust
/// Linear gain actually sent to an audio source: muted always means silence.
pub(crate) fn effective_gain(muted: bool, volume: f32) -> f32 {
    if muted { 0.0 } else { volume.clamp(0.0, 1.0) }
}
```

- [ ] **Step 5: ให้ `app_windows.rs` ใช้ module ใหม่**

- ลบ `struct PlaylistState` (บรรทัด 164-171) และ import `crate::playlist::PlaylistState`
- `set_playlist`: แทนการสร้าง struct ตรง ๆ ด้วย

```rust
let previous = self.playlist.as_ref().and_then(|state| state.current);
self.playlist = Some(PlaylistState::new(items, interval_secs, shuffle, enabled, previous, Instant::now()));
Ok(ResponseBody::Playlist(self.playlist_status()))
```

- `playlist_status` → `self.playlist.as_ref().map(|s| s.status(Instant::now())).unwrap_or_else(PlaylistStatus::empty)`
- `advance_playlist`: ใช้ `state.advance(Instant::now(), playlist_random_pick)` แล้ว `self.apply(config)` (ถ้า `None` คืน status เดิม)
- `playlist_step`: `if self.playlist.as_ref().is_some_and(|s| s.due(Instant::now())) { ... }`
- `set_audio`: หลังอัปเดต config ให้เรียก

```rust
let gain = crate::policy::effective_gain(slot.config.playback.muted, slot.config.volume);
if let Asset::Video(video) = &mut slot.asset {
    if let Some(player) = &video.player {
        player.set_volume(gain);
    }
}
```

- [ ] **Step 6: เพิ่ม playlist + SetAudio ใน `app.rs` (Linux)**

- เพิ่ม field ใน `struct App`: `playlist: Option<crate::playlist::PlaylistState>,` (init `None` ใน `serve`)
- ใน `dispatch` แทน arm เดิมบรรทัด 719-723 ด้วย:

```rust
IpcCall::SetPlaylist { items, interval_secs, shuffle, enabled } => {
    self.set_playlist(items, interval_secs, shuffle, enabled)
}
IpcCall::AdvancePlaylist => self.advance_playlist(),
IpcCall::GetPlaylist => Ok(ResponseBody::Playlist(self.playlist_status())),
IpcCall::SetAudio { target, muted, volume } => {
    self.set_audio(target.as_ref(), muted, volume)
}
```

- เพิ่มเมธอดใน `impl App`:

```rust
fn playlist_status(&self) -> PlaylistStatus {
    self.playlist
        .as_ref()
        .map(|state| state.status(Instant::now()))
        .unwrap_or_else(PlaylistStatus::empty)
}

fn set_playlist(&mut self, items: Vec<WallpaperConfig>, interval_secs: u64, shuffle: bool, enabled: bool) -> Result<ResponseBody, Error> {
    let previous = self.playlist.as_ref().and_then(|state| state.current);
    self.playlist = Some(crate::playlist::PlaylistState::new(items, interval_secs, shuffle, enabled, previous, Instant::now()));
    Ok(ResponseBody::Playlist(self.playlist_status()))
}

fn advance_playlist(&mut self) -> Result<ResponseBody, Error> {
    let Some(state) = self.playlist.as_mut() else {
        return Ok(ResponseBody::Playlist(PlaylistStatus::empty()));
    };
    let now = Instant::now();
    let Some(config) = state.advance(now, playlist_random_pick) else {
        return Ok(ResponseBody::Playlist(self.playlist_status()));
    };
    if let Err(err) = self.apply(config) {
        tracing::warn!("playlist advance: {err}");
    }
    Ok(ResponseBody::Playlist(self.playlist_status()))
}

fn playlist_step(&mut self) {
    let due = self.playlist.as_ref().is_some_and(|state| state.due(Instant::now()));
    if due {
        if let Err(err) = self.advance_playlist() {
            tracing::warn!("playlist timer: {err}");
        }
    }
}

fn set_audio(&mut self, target: Option<&MonitorTarget>, muted: Option<bool>, volume: Option<f32>) -> Result<ResponseBody, Error> {
    let apply_to = |config: &mut WallpaperConfig| {
        if let Some(value) = muted {
            config.playback.muted = value;
        }
        if let Some(value) = volume {
            config.volume = value;
        }
    };
    let gpu = match target {
        None => self.slots.keys().copied().collect::<Vec<_>>(),
        Some(target) => self.matching_slots(target).unwrap_or_default(),
    };
    for id in gpu {
        if let Some(slot) = self.slots.get_mut(&id) {
            apply_to(&mut slot.config);
            let gain = crate::policy::effective_gain(slot.config.playback.muted, slot.config.volume);
            if let Asset::Video(player) = &slot.asset {
                player.set_volume(gain);
            }
        }
    }
    if let Some(config) = &mut self.broadcast {
        apply_to(config);
    }
    let web = match target {
        None => self.webs.keys().copied().collect::<Vec<_>>(),
        Some(target) => self.web_ids(target).unwrap_or_default(),
    };
    for id in web {
        if let Some(slot) = self.webs.get_mut(&id) {
            apply_to(&mut slot.config);
        }
    }
    Ok(ResponseBody::Ack)
}

fn playlist_random_pick(length: usize) -> usize {
    if length == 0 {
        return 0;
    }
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|span| span.as_nanos() as u64)
        .unwrap_or(0);
    ((nanos ^ u64::from(std::process::id())) % length as u64) as usize
}
```

- เรียก `self.playlist_step();` เป็นบรรทัดแรกของ `apply_context` (ทำงานทุก 1 วินาทีจาก `arm_policy_timer`)
- หมายเหตุในโค้ด: `VideoPlayer::open` ที่ `muted=true` จะไม่เปิด audio stream จึงต้อง apply ใหม่ถ้าจะเปิดเสียง (เขียน comment กำกับใน `set_audio`)

- [ ] **Step 7: รันเทสต์ให้ผ่าน**

Run: `cargo test --offline --lib -p lumora-daemon`
Expected: PASS ทุกเทสต์ รวม 4 เทสต์ playlist + 1 effective_gain

- [ ] **Step 8: Commit**

```bash
git add crates/iris-daemon/src/playlist.rs crates/iris-daemon/src/lib.rs crates/iris-daemon/src/app.rs crates/iris-daemon/src/app_windows.rs crates/iris-daemon/src/policy.rs
git commit -m "feat(daemon): share the playlist timer and implement SetAudio on Linux"
```

---

### Task 8: Hardware decode default + decode-size guard (F8)

**Skill:** `test-driven-development` · ถ้าเทสต์ Windows-only หรือ MF decode มีปัญหา → `systematic-debugging`

**Files:**
- Modify: `crates/iris-video/src/mf_session.rs:373-420` (`set_nv12`), `:635-720` (`hw_adapter`, `software_decode_forced`, `decode_inner`) + tests

**Interfaces:**
- Consumes: `D3D11CreateDevice`, `CreateDXGIFactory1` (มีอยู่)
- Produces:
  - `fn should_scale_decode(target: (u32, u32), native: (u32, u32)) -> bool`
  - `fn hardware_decode_allowed(no_hw_env: bool, marker_exists: bool) -> bool`

- [ ] **Step 1: เขียนเทสต์ที่ยังไม่ผ่าน** (ท้าย `mf_session.rs` ใน `mod tests` ที่มีอยู่)

```rust
#[test]
fn decode_size_only_scales_down() {
    assert!(should_scale_decode((1920, 1080), (3840, 2160)));
    assert!(should_scale_decode((1920, 1080), (1920, 1080)));
    assert!(!should_scale_decode((3840, 2160), (1920, 1080)));
    assert!(!should_scale_decode((1, 1080), (1920, 1080)));
}

#[test]
fn hardware_decode_is_on_by_default() {
    assert!(hardware_decode_allowed(false, false));
    assert!(!hardware_decode_allowed(true, false));
    assert!(!hardware_decode_allowed(false, true));
}
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้ม**

Run: `cargo test --offline -p iris-video decode_size_only_scales_down`
Expected: FAIL — ฟังก์ชันไม่มี

- [ ] **Step 3: แก้ `set_nv12`**

เพิ่ม:

```rust
fn should_scale_decode(target: (u32, u32), native: (u32, u32)) -> bool {
    target.0 >= 2 && target.1 >= 2 && target.0 <= native.0 && target.1 <= native.1
}
```

ใน `set_nv12` เปลี่ยนเงื่อนไข `if width >= 2 && height >= 2 && width <= native_w.max(width) && height <= native_h.max(height)` เป็น `if should_scale_decode((width, height), (native_w, native_h))`

- [ ] **Step 4: แก้ `hw_adapter` / `software_decode_forced` / `decode_inner`**

- `hw_adapter()`: ลบ `fallback` (AMD) ทิ้ง — คืนเฉพาะ adapter ที่ `VendorId != 0x1002`; ถ้าไม่เจอคืน `None`
- แทน `software_decode_forced()` ด้วย:

```rust
fn hardware_decode_allowed(no_hw_env: bool, marker_exists: bool) -> bool {
    !no_hw_env && !marker_exists
}
```

- ใน `decode_inner` แทนบล็อก `let hw = if software_decode_forced() { None } else { mark_hw_attempt(); HwDevice::try_new() };` ด้วย:

```rust
let no_hw_env = std::env::var_os("IRIS_NO_HW_DECODE").is_some();
let marker_exists = hw_attempt_marker().is_some_and(|path| path.is_file());
let hw = if hardware_decode_allowed(no_hw_env, marker_exists) && hw_adapter().is_some() {
    mark_hw_attempt();
    HwDevice::try_new()
} else {
    None
};
```

- อัปเดต doc comment ของ `software_decode_forced` เดิม (บรรทัด 693-701) ให้ตรงกับพฤติกรรมใหม่ (hardware เป็นค่าเริ่มต้น, `IRIS_NO_HW_DECODE=1` หรือ marker บังคับ software, เครื่องที่มีแต่ AMD ใช้ software)

- [ ] **Step 5: รันเทสต์ให้ผ่าน**

Run: `cargo test --offline -p iris-video`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add crates/iris-video/src/mf_session.rs
git commit -m "fix(video): enable hardware decode by default and stop upscaling decodes"
```

---

### Task 9: Library default order + Furis import folder (F9)

**Skill:** `test-driven-development`

**Files:**
- Modify: `src-tauri/src/commands.rs:531-552` (`default_library_path`) + tests
- Modify: `src-tauri/src/import_url.rs:365-374` (`import_dir`) + tests

**Interfaces:**
- Consumes: `std::env::var_os("HOME" | "USERPROFILE")`
- Produces:
  - `commands.rs`: `fn pick_library_dir(home: &Path) -> PathBuf`
  - `import_url.rs`: `fn import_dir_under(home: &Path) -> PathBuf`

- [ ] **Step 1: เขียนเทสต์ที่ยังไม่ผ่าน**

`commands.rs` tests:

```rust
#[test]
fn default_library_prefers_wallpaper_then_furis_then_pictures() {
    let home = scratch("lib-order");
    std::fs::create_dir_all(home.join("Pictures")).expect("pictures");
    assert_eq!(pick_library_dir(&home), home.join("Pictures"));
    std::fs::create_dir_all(home.join("Pictures").join("Furis")).expect("furis");
    assert_eq!(pick_library_dir(&home), home.join("Pictures").join("Furis"));
    std::fs::create_dir_all(home.join("Pictures").join("Lumora")).expect("lumora");
    assert_eq!(pick_library_dir(&home), home.join("Pictures").join("Furis"));
    std::fs::create_dir_all(home.join("Wallpaper")).expect("wallpaper");
    assert_eq!(pick_library_dir(&home), home.join("Wallpaper"));
    let _ = std::fs::remove_dir_all(&home);
}
```

`import_url.rs` tests:

```rust
#[test]
fn imports_land_in_pictures_furis_imports() {
    let dir = import_dir_under(Path::new("/home/a"));
    assert_eq!(dir, Path::new("/home/a").join("Pictures").join("Furis").join("Imports"));
}
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้ม**

Run: `cargo test --offline -p lumora --lib default_library_prefers`
Run: `cargo test --offline -p lumora --lib imports_land_in`
Expected: FAIL — ฟังก์ชันไม่มี

- [ ] **Step 3: แก้ implementation**

`commands.rs`:

```rust
fn pick_library_dir(home: &Path) -> PathBuf {
    let candidates = [
        home.join("Wallpaper"),
        home.join("Pictures").join("Furis"),
        home.join("Pictures").join("Lumora"),
        home.join("Pictures").join("Iris"),
        home.join("Pictures"),
    ];
    for candidate in &candidates {
        if candidate.is_dir() {
            return candidate.clone();
        }
    }
    home.to_path_buf()
}

pub fn default_library_path() -> String {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|value| !value.is_empty())
        .map(PathBuf::from);
    match home {
        Some(home) => pick_library_dir(&home).display().to_string(),
        None => String::new(),
    }
}
```

`import_url.rs`:

```rust
fn import_dir() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| "download: HOME is not set".to_owned())?;
    Ok(import_dir_under(&home))
}

fn import_dir_under(home: &Path) -> PathBuf {
    home.join("Pictures").join("Furis").join("Imports")
}
```

- [ ] **Step 4: รันเทสต์ให้ผ่าน**

Run: `cargo test --offline -p lumora --lib`
Expected: PASS (22 tests)

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/commands.rs src-tauri/src/import_url.rs
git commit -m "fix(manager): prefer Furis folders in the default library and import into Pictures/Furis/Imports"
```

---

### Task 10: Thumbnail cache safety + duration probe cache (F10, F11)

**Skill:** `test-driven-development`

**Files:**
- Modify: `src-tauri/src/commands.rs` (`video_thumb_data_url` :281-325, `meta_line` :377-440, `probe_duration_secs` :420-445, callers `:889,:939`) + tests

**Interfaces:**
- Consumes: `store::data_dir()` (`src-tauri/src/store.rs:92-100`), `sha2`/`hex` (มีใน `src-tauri/Cargo.toml`)
- Produces:
  - `fn thumb_cache_dir() -> PathBuf`
  - `fn thumb_cache_file(path: &Path, mtime_secs: u64) -> PathBuf`
  - `fn prune_thumb_cache(dir: &Path, now: std::time::SystemTime)`
  - `fn probe_duration_cached(path: &Path, mtime_secs: u64, allow_probe: bool) -> Option<u64>`
  - `pub fn meta_line(path: &Path, kind: &str, allow_probe: bool) -> String` (เปลี่ยน signature)

- [ ] **Step 1: เขียนเทสต์ที่ยังไม่ผ่าน**

```rust
#[test]
fn thumb_cache_names_do_not_collide_for_same_stem_and_mtime() {
    let a = thumb_cache_file(Path::new("/wallpapers/a/clip.mp4"), 1_700_000_000);
    let b = thumb_cache_file(Path::new("/wallpapers/b/clip.mp4"), 1_700_000_000);
    assert_ne!(a, b);
    assert!(a.starts_with(thumb_cache_dir()));
    assert_eq!(a, thumb_cache_file(Path::new("/wallpapers/a/clip.mp4"), 1_700_000_000));
}

#[test]
fn duration_cache_key_changes_with_mtime() {
    assert_ne!(duration_key(Path::new("/v/a.mp4"), 1), duration_key(Path::new("/v/a.mp4"), 2));
    assert_eq!(duration_key(Path::new("/v/a.mp4"), 1), duration_key(Path::new("/v/a.mp4"), 1));
}

#[test]
fn missing_video_has_no_duration() {
    let missing = std::env::temp_dir().join("iris-no-such-video.mp4");
    assert_eq!(probe_duration_cached(&missing, 0, true), None);
}
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้ม**

Run: `cargo test --offline -p lumora --lib thumb_cache_names`
Expected: FAIL — ฟังก์ชันไม่มี

- [ ] **Step 3: แก้ implementation**

- `thumb_cache_dir()` = `store::data_dir().join("thumbs")`; สร้างด้วย `fs::create_dir_all` แล้วบน `#[cfg(unix)]` ตั้ง permission `0o700` ผ่าน `std::os::unix::fs::PermissionsExt`
- `thumb_cache_file`: `let hash = hex::encode(&Sha256::digest(path.to_string_lossy().as_bytes())[..8]); dir.join(format!("{hash}-{mtime_secs}.png"))` (เพิ่ม `use sha2::{Digest, Sha256};`)
- `video_thumb_data_url`: ใช้ `thumb_cache_file(path, stamp)` แทน `format!("{safe}-{stamp}.png")`; เรียก `prune_thumb_cache(&cache_dir, std::time::SystemTime::now())` หลังสร้าง dir
- `prune_thumb_cache(dir, now)`: ลบไฟล์ `.png` ที่ `modified` เก่ากว่า 30 วัน (`now.duration_since(modified) > 30 วัน`) — ไม่คืน error
- duration cache:

```rust
fn duration_key(path: &Path, mtime_secs: u64) -> String {
    format!("{}@{mtime_secs}", path.display())
}

fn probe_duration_cached(path: &Path, mtime_secs: u64, allow_probe: bool) -> Option<u64> {
    static CACHE: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<String, Option<u64>>>> =
        std::sync::OnceLock::new();
    let cache = CACHE.get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()));
    let key = duration_key(path, mtime_secs);
    if let Ok(map) = cache.lock() {
        if let Some(hit) = map.get(&key) {
            return *hit;
        }
    }
    if !allow_probe || !path.is_file() {
        return None;
    }
    let value = probe_duration_secs(path);
    if let Ok(mut map) = cache.lock() {
        map.insert(key, value);
    }
    value
}
```

- `meta_line(path, kind, allow_probe)`: คำนวณ `mtime_secs` จาก `fs::metadata(path).modified()` แล้วเรียก `probe_duration_cached(path, mtime_secs, allow_probe)` แทน `probe_duration_secs(path)`
- ใน `list_path` (บรรทัด 871-940): นับ index ของ entry แล้วส่ง `allow_probe = index < 24` ให้ `meta_line` ทั้งสองจุด (บรรทัด 889, 939) — เพิ่ม `const MAX_PROBES_PER_LIST: usize = 24;`

- [ ] **Step 4: รันเทสต์ให้ผ่าน**

Run: `cargo test --offline -p lumora --lib`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/commands.rs
git commit -m "fix(manager): cache video durations, cap probes, and harden the thumbnail cache"
```

---

### Task 11: Workshop + detail drawer accessibility and errors (F12)

**Skill:** `test-driven-development` + `ui-ux-pro-max` (ตรวจ Modal Dialog Focus / Escape / focus return / label)

**Files:**
- Create: `src/workshop.ts` (helper `parentDir`, `workshopEnabled`)
- Create: `src/workshop.test.ts`
- Modify: `src/components/WorkshopView.tsx`
- Modify: `src/components/LibraryView.tsx:502-508,561-568`
- Modify: `src/App.tsx:993-1022` (drawer focus trap)
- Modify: `src-tauri/src/commands.rs` (`workshop_install` :1539-1560) + test

**Interfaces:**
- Consumes: `useFocusTrap` (`src/hooks/useFocusTrap.ts`), `t` (`src/i18n.ts`)
- Produces:
  - `src/workshop.ts`: `export function parentDir(path: string): string`, `export const WORKSHOP_ENABLED: boolean`
  - `WorkshopViewProps.onInstalled: (path: string) => void`
  - `commands.rs`: `fn validate_workshop_args(url: &str, sha256: &str) -> Result<(), String>`

- [ ] **Step 1: เขียนเทสต์ frontend ที่ยังไม่ผ่าน** (`src/workshop.test.ts`)

```ts
import { describe, expect, test } from "bun:test";
import { parentDir } from "./workshop";

describe("parentDir", () => {
  test("handles unix and windows separators", () => {
    expect(parentDir("/home/a/Pictures/Furis/Imports/clip.mp4")).toBe("/home/a/Pictures/Furis/Imports");
    expect(parentDir("C:\\Users\\a\\Pictures\\Furis\\Imports\\clip.mp4")).toBe("C:\\Users\\a\\Pictures\\Furis\\Imports");
    expect(parentDir("C:/Users/a/Pictures/clip.mp4")).toBe("C:/Users/a/Pictures");
  });
  test("root paths stay put", () => {
    expect(parentDir("/clip.mp4")).toBe("/");
    expect(parentDir("clip.mp4")).toBe("");
  });
});
```

- [ ] **Step 2: เขียนเทสต์ Rust ที่ยังไม่ผ่าน** (`commands.rs` tests)

```rust
#[test]
fn workshop_args_require_https_and_64_hex_sha256() {
    let sha = "a".repeat(64);
    assert!(validate_workshop_args("https://example.com/a.png", &sha).is_ok());
    assert!(validate_workshop_args("http://example.com/a.png", &sha).is_err());
    assert!(validate_workshop_args("https://example.com/a.png", "abc").is_err());
    assert!(validate_workshop_args("https://example.com/a.png", &"g".repeat(64)).is_err());
}
```

- [ ] **Step 3: รันเทสต์ให้เห็นว่าล้ม**

Run: `npx --yes bun@1 test src/workshop.test.ts`
Run: `cargo test --offline -p lumora --lib workshop_args_require`
Expected: FAIL — module/function ไม่มี

- [ ] **Step 4: สร้าง `src/workshop.ts`**

```ts
/** True when a workshop catalog URL was set at build time. */
export const WORKSHOP_ENABLED = String(import.meta.env.VITE_WORKSHOP_CATALOG_URL ?? "").trim().length > 0;

/** Folder containing `path`, keeping the path's own separator style. */
export function parentDir(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  if (cut < 0) return "";
  if (cut === 0) return trimmed.slice(0, 1);
  return trimmed.slice(0, cut);
}
```

- [ ] **Step 5: แก้ `WorkshopView.tsx`**

- เพิ่ม `const dialogRef = useRef<HTMLDivElement>(null); useFocusTrap(dialogRef, true);` และ effect ฟัง `Escape` → `onClose()`; ใส่ `ref={dialogRef}` ที่ `div.glass-panel` ด้านใน
- เพิ่ม state `const [installError, setInstallError] = useState<string | null>(null);`
- ใน `install()`: `setInstallError(null)`; `const media = await workshopInstall(item.url, item.sha256); setNotice(...); onInstalled(media.path);`; ใน `catch` → `setInstallError(errorText(err))` (ไม่เรียก `setError` อีก); `load()` เคลียร์ `installError` ด้วย
- เพิ่มการแสดงผล `installError` ใต้ `notice`: `<p className="mt-2 text-xs text-destructive">{installError}</p>`
- prop `onInstalled: (path: string) => void`

- [ ] **Step 6: แก้ `LibraryView.tsx`**

- import `{ WORKSHOP_ENABLED } from "../workshop";`
- ปุ่ม Workshop (บรรทัด 561-568): ห่อด้วย `{WORKSHOP_ENABLED ? (...) : null}`
- `onInstalled={(path) => { setShowWorkshop(false); const dir = parentDir(path); if (dir) void openFolder(dir, false); }}` (import `parentDir`)

- [ ] **Step 7: แก้ `App.tsx` drawer**

- เพิ่ม `const drawerRef = useRef<HTMLDivElement | null>(null);` และ `useFocusTrap(drawerRef, detailOpen);`
- ใส่ `ref={drawerRef}` ที่ `div` ครอบ `InspectorPanel` (บรรทัด 996)

- [ ] **Step 8: แก้ `commands.rs` `workshop_install`**

แยก helper:

```rust
fn validate_workshop_args(url: &str, sha256: &str) -> Result<(), String> {
    if !url.trim().starts_with("https://") {
        return Err("workshop: only https links can be installed".to_owned());
    }
    if sha256.len() != 64 || !sha256.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("workshop: sha256 must be 64 hex characters".to_owned());
    }
    Ok(())
}
```

แล้วใน `workshop_install` เรียก `validate_workshop_args(&url, &sha256)?;` แทนการเช็ก inline เดิม (คง logic `import_media_url` + SHA verify + ลบไฟล์เมื่อไม่ตรงไว้เหมือนเดิม)

- [ ] **Step 9: รันเทสต์ให้ผ่าน**

Run: `npx --yes bun@1 test src/workshop.test.ts`
Run: `node node_modules/typescript/bin/tsc --noEmit`
Run: `cargo test --offline -p lumora --lib`
Expected: PASS ทั้งหมด

- [ ] **Step 10: Commit**

```bash
git add src/workshop.ts src/workshop.test.ts src/components/WorkshopView.tsx src/components/LibraryView.tsx src/App.tsx src-tauri/src/commands.rs
git commit -m "fix(ui): trap focus in workshop and drawer, keep the catalog on install errors, validate workshop args"
```

---

### Task 12: FPS validation error + presets (F13)

**Skill:** `test-driven-development` + `ui-ux-pro-max` (ตรวจ hint/feedback ของฟอร์ม)

**Files:**
- Create: `src/fps.ts`, `src/fps.test.ts`
- Modify: `src/App.tsx:64-72,385-420,422-451,487-507`
- Modify: `src/components/SettingsPanel.tsx:70-76` + เพิ่ม hint ใต้ input FPS
- Modify: `src/i18n.ts` (เพิ่ม `settings.fpsCapHint` en/th)

**Interfaces:**
- Consumes: `t` (`src/i18n.ts`)
- Produces: `src/fps.ts`: `export type FpsParse = { ok: true; value: number | null } | { ok: false }; export function parseOptionalFps(value: string): FpsParse`

- [ ] **Step 1: เขียนเทสต์ที่ยังไม่ผ่าน** (`src/fps.test.ts`)

```ts
import { describe, expect, test } from "bun:test";
import { parseOptionalFps } from "./fps";

describe("parseOptionalFps", () => {
  test("empty means uncapped", () => {
    expect(parseOptionalFps("")).toEqual({ ok: true, value: null });
    expect(parseOptionalFps("  ")).toEqual({ ok: true, value: null });
  });
  test("accepts integers 1..=1000", () => {
    expect(parseOptionalFps("60")).toEqual({ ok: true, value: 60 });
    expect(parseOptionalFps("1")).toEqual({ ok: true, value: 1 });
    expect(parseOptionalFps("1000")).toEqual({ ok: true, value: 1000 });
  });
  test("rejects zero, out of range, fractions, and text", () => {
    for (const bad of ["0", "1001", "60.5", "abc", "-5", "1e3"]) {
      expect(parseOptionalFps(bad).ok).toBe(false);
    }
  });
});
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้ม**

Run: `npx --yes bun@1 test src/fps.test.ts`
Expected: FAIL — module ไม่มี

- [ ] **Step 3: สร้าง `src/fps.ts`**

```ts
export type FpsParse = { ok: true; value: number | null } | { ok: false };

/** Parse the optional frame-rate cap field. Empty means uncapped. */
export function parseOptionalFps(value: string): FpsParse {
  const trimmed = value.trim();
  if (trimmed === "") return { ok: true, value: null };
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000) return { ok: false };
  return { ok: true, value: parsed };
}
```

- [ ] **Step 4: แก้ `App.tsx`**

- ลบ `parseOptionalFps` เดิม (บรรทัด 64-72) แล้ว import จาก `./fps`
- ใน `buildConfig` (คง return type `WallpaperConfig | null` เดิม): เมื่อ `!fps.ok` หรือ `!battery.ok` ให้ `throw new Error(t(active.language, "app.fpsError", { label }))` (ส่วน `sourceFor` คืน `null` เหมือนเดิม)
- ใน `applySaved`: ครอบ `const config = buildConfig(...)` ด้วย try/catch → `toasts.push("error", errorText(err))` แล้ว return (ไม่ต้องเปลี่ยน toast "unsupported" ของกรณี `sourceFor` null)
- ใน `useEffect` ที่ส่ง playlist (บรรทัด 493-495): เปลี่ยน `.map(...)` เป็น loop ที่ try/catch ต่อ item แล้วเก็บเฉพาะที่สร้างได้

- [ ] **Step 5: แก้ `SettingsPanel.tsx` + i18n**

- `FPS_PRESETS` เหลือ `["" (uncapped), "30", "60"]`
- ใต้ input `#settings-fps-cap` เพิ่ม `<p className="mt-1 text-[11px] text-muted-foreground">{t(settings.language, "settings.fpsCapHint")}</p>`
- `i18n.ts` เพิ่ม en: `"settings.fpsCapHint": "Windows caps presentation at 60 fps; higher values only apply where the compositor paces frames."` และ th: `"settings.fpsCapHint": "บน Windows ตัวคุมเฟรมไม่เกิน 60 fps ค่าที่สูงกว่านั้นมีผลเฉพาะระบบที่คอมโพสิเตอร์คุมจังหวะเฟรมเอง"`

- [ ] **Step 6: รันเทสต์ให้ผ่าน**

Run: `npx --yes bun@1 test`
Run: `node node_modules/typescript/bin/tsc --noEmit`
Expected: PASS ทั้งหมด

- [ ] **Step 7: Commit**

```bash
git add src/fps.ts src/fps.test.ts src/App.tsx src/components/SettingsPanel.tsx src/i18n.ts
git commit -m "fix(ui): report the real FPS validation error and drop misleading 120/144 presets"
```

---

### Task 13: Import hardening (F14)

**Skill:** `test-driven-development`

**Files:**
- Modify: `src-tauri/src/import_url.rs` (`validate_url` :237-262, `checked_addresses` :213-235, `create_unique` visibility) + tests
- Modify: `src-tauri/src/commands.rs` (`import_media_files`, `allow_media_path`, `allow_saved_library`, tests `scratch()`)

**Interfaces:**
- Consumes: `reqwest::Url`, `url::Host`
- Produces:
  - `import_url.rs`: `pub(crate) fn create_unique(...)`, `fn host_for_pinning(url: &reqwest::Url) -> Option<String>`
  - `commands.rs`: `fn saved_library_file() -> PathBuf` (อยู่ใต้ `store::data_dir()`)

- [ ] **Step 1: เขียนเทสต์ที่ยังไม่ผ่าน**

`import_url.rs` tests:

```rust
#[test]
fn http_links_are_rejected() {
    assert!(validate_url("http://example.com/a.png").is_err());
    assert!(validate_url("https://example.com/a.png").is_ok());
}

#[test]
fn ipv6_literal_host_has_no_brackets_for_pinning() {
    let url = reqwest::Url::parse("https://[2606:4700:4700::1111]/a.png").unwrap();
    assert_eq!(host_for_pinning(&url).as_deref(), Some("2606:4700:4700::1111"));
}
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้ม**

Run: `cargo test --offline -p lumora --lib http_links_are_rejected`
Expected: FAIL

- [ ] **Step 3: แก้ `import_url.rs`**

- `validate_url`: เปลี่ยนเงื่อนไข scheme เป็น `if url.scheme() != "https" { return Err("url: only https links can be downloaded".to_owned()); }` (อัปเดตข้อความ error และ doc comment ด้านบนไฟล์)
- เพิ่ม (ไม่ต้องเพิ่ม dependency `url` — ใช้ `host_str()` แล้วตัดวงเล็บออก):

```rust
fn host_for_pinning(url: &reqwest::Url) -> Option<String> {
    let host = url.host_str()?;
    let bare = host.strip_prefix('[').and_then(|s| s.strip_suffix(']')).unwrap_or(host);
    Some(bare.to_owned())
}
```

- `checked_addresses`: ใช้ `let host = host_for_pinning(url).ok_or_else(|| "url: the link has no host".to_owned())?;` แทน `host_str()` และเช็ก literal IP ด้วย `if let Ok(ip) = host.parse::<std::net::IpAddr>()` (ครอบทั้ง v4/v6 ไม่มีวงเล็บ)
- `create_unique` เปลี่ยนเป็น `pub(crate) fn create_unique`
- ใน `fetch` เทียบ `addresses[0].ip().to_string() == host` ใช้ได้ต่อเพราะ `host` ไม่มีวงเล็บแล้ว (และ `resolve_to_addrs` รับ host แบบไม่มีวงเล็บ)

- [ ] **Step 4: แก้ `commands.rs`**

- `import_media_files`: แทน loop `while destination.exists()` + `fs::copy` ด้วย

```rust
let (destination, mut file) = crate::import_url::create_unique(&library, &stem, &extension)
    .map_err(|err| format!("{err}"))?;
std::io::copy(&mut source_file, &mut file).map_err(|err| err.to_string())?;
```

(เปิด `source_file` ด้วย `fs::File::open(source)` ก่อน; คงการคืน `destination.display().to_string()`)

- `allow_media_path` / `allow_saved_library`: เปลี่ยน path ของ `library-folder.txt` เป็น `store::data_dir().join("library-folder.txt")` (เพิ่ม helper `fn saved_library_file() -> PathBuf`); ใน `allow_saved_library` หลังอ่าน path ให้เช็ก `fs::symlink_metadata(&dir).map(|m| m.file_type().is_dir()).unwrap_or(false)` ก่อนเรียก `allow_directory`
- tests `scratch()`: เปลี่ยนเป็น

```rust
fn scratch(label: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let path = std::env::temp_dir().join(format!("iris-ui-{label}-{}-{nanos}", std::process::id()));
    fs::create_dir_all(&path).expect("scratch dir");
    path
}
```

- [ ] **Step 5: รันเทสต์ให้ผ่าน**

Run: `cargo test --offline -p lumora --lib`
Expected: PASS (ทุกเทสต์ รวมเทสต์ใหม่)

- [ ] **Step 6: Commit**

```bash
git add src-tauri/src/import_url.rs src-tauri/src/commands.rs
git commit -m "fix(manager): https-only imports, IPv6 host pinning, and safer media-file copies"
```

---

### Task 14: Persist Safe Mode across restarts (F18a)

**Skill:** `test-driven-development` · จบแล้ว `requesting-code-review`

**Files:**
- Create: `src-tauri/src/safemode.rs`
- Modify: `src-tauri/src/lib.rs` (manage module, initialize `safe_mode` from disk, watchdog activates marker, `retry_safe_mode` clears marker)
- Modify: `src-tauri/src/commands.rs`? ไม่ต้อง — `retry_safe_mode` อยู่ใน `lib.rs`

**Interfaces:**
- Consumes: `iris_core::state_dir()`
- Produces: `safemode::{is_active() -> bool, activate(last_wallpaper: &str) -> Result<(), String>, clear() -> Result<(), String>}` + testable `*_in(dir: &Path, ...)` helpers

- [ ] **Step 1: เขียนเทสต์ที่ยังไม่ผ่าน** (ท้าย `safemode.rs`)

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marker_roundtrip_and_clear() {
        let dir = std::env::temp_dir().join(format!("iris-safemode-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        assert!(!is_active_in(&dir));
        activate_in(&dir, "clip.mp4").expect("activate");
        assert!(is_active_in(&dir));
        assert!(std::fs::read_to_string(dir.join("safe-mode")).unwrap().contains("clip.mp4"));
        clear_in(&dir).expect("clear");
        assert!(!is_active_in(&dir));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้ม**

Run: `cargo test --offline -p lumora --lib marker_roundtrip`
Expected: FAIL — module ไม่มี

- [ ] **Step 3: สร้าง `safemode.rs`**

```rust
//! Safe Mode marker: after 3 daemon crashes in 60 s the manager writes
//! `safe-mode` next to the saved wallpaper and skips auto-start on the next launch.

use std::path::{Path, PathBuf};

fn marker_path_in(dir: &Path) -> PathBuf {
    dir.join("safe-mode")
}

pub fn is_active_in(dir: &Path) -> bool {
    marker_path_in(dir).is_file()
}

pub fn activate_in(dir: &Path, last_wallpaper: &str) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|err| err.to_string())?;
    std::fs::write(marker_path_in(dir), format!("{last_wallpaper}\n")).map_err(|err| err.to_string())
}

pub fn clear_in(dir: &Path) -> Result<(), String> {
    let path = marker_path_in(dir);
    if path.is_file() {
        std::fs::remove_file(path).map_err(|err| err.to_string())?;
    }
    Ok(())
}

pub fn is_active() -> bool {
    is_active_in(&iris_core::state_dir())
}

pub fn activate(last_wallpaper: &str) -> Result<(), String> {
    activate_in(&iris_core::state_dir(), last_wallpaper)
}

pub fn clear() -> Result<(), String> {
    clear_in(&iris_core::state_dir())
}
```

- [ ] **Step 4: แก้ `lib.rs`**

- เพิ่ม `mod safemode;`
- `let safe_mode = Arc::new(AtomicBool::new(safemode::is_active()));`
- ใน `retry_safe_mode`: `let _ = safemode::clear();` ก่อน `state.0.store(false, ...)`
- ใน watchdog ตอน `crashes.len() >= 3`: `let _ = safemode::activate(&last);` ก่อน `restore_original_wallpaper()`
- ใน boot task (`install_tray` spawn ตอนเริ่ม): ถ้า `safe_mode.load(...)` เป็น true ให้ตั้ง `status` เป็น `"Furis: Safe Mode — desktop wallpaper restored"` และข้าม `ensure_running` (ตรวจ `safe_mode` ก่อนเรียก supervisor)

- [ ] **Step 5: รันเทสต์ให้ผ่าน**

Run: `cargo test --offline -p lumora --lib safemode`
Run: `cargo test --offline -p lumora --lib`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src-tauri/src/safemode.rs src-tauri/src/lib.rs
git commit -m "feat(manager): persist Safe Mode across restarts"
```

---

### Task 15: Remove dead code + small UI fixes (F15, F16)

**Skill:** `ponytail` (การแก้ที่เล็กที่สุด) + `ui-ux-pro-max` (aria-label/scale label)

**Files:**
- Delete: `src/hooks/useDaemon.ts`, `src/hooks/useToasts.ts`
- Modify: `src/components/ToastStack.tsx:1` (import `ToastItem` from `../store`)
- Modify: `src/settings.ts` (ลบ `saveSettings`, `nextPlaylistIndex`, field `reducedMotion`) + `src/settings.test.ts`
- Modify: `src/store/index.ts:62-86`, `src/hooks/useDaemonStore.ts:102-132`, `src/App.tsx:88-99,1034-1035`, `src/components/DisplaySelector.tsx:34,101,179-180` (ลบ `ramHistory`)
- Modify: `src/components/InspectorPanel.tsx` (aria-label + `useEffect` allowMediaPath)
- Modify: `src/components/NowPlayingBar.tsx:152` (แปล scale)
- Modify: `src/App.tsx` `handleDropPaths` (fallback default library)
- Modify: `src/i18n.ts` (เพิ่ม `insp.close` en/th)
- Modify: `package.json` (เพิ่ม `"test": "bun test"`)

**Interfaces:**
- Consumes: `defaultLibraryPath` (`src/api.ts:89`), `useFocusTrap` ไม่เกี่ยว
- Produces: ไม่มี public interface ใหม่

- [ ] **Step 1: ลบไฟล์/ฟังก์ชันตาย**

```bash
git rm src/hooks/useDaemon.ts src/hooks/useToasts.ts
```

- `ToastStack.tsx`: `import type { ToastItem } from "../store";`
- `settings.ts`: ลบ `saveSettings`, `nextPlaylistIndex`, และ `reducedMotion` ออกจาก `ManagerSettings`, `defaultSettings`, `sanitizeSettings`; ลบเคส `reducedMotion` ใน `settings.test.ts` ถ้ามี
- `store/index.ts`: ลบ `ramHistory` ออกจาก `DaemonState` (type + initial)
- `useDaemonStore.ts`: ลบตัวแปร `ramPct` และบรรทัด `patch.ramHistory = ...`
- `App.tsx`: ลบ `ramHistory` selector, field ใน object `daemon`, และ prop ที่ส่งให้ `DisplaySelector`
- `DisplaySelector.tsx`: ลบ `ramHistory` จาก props/type และลบ `{/* ramHistory retained ... */}` + `<span className="sr-only">`

- [ ] **Step 2: แก้ UI เล็กน้อย**

- `InspectorPanel.tsx`: เปลี่ยน `aria-label={t(settings.language, "onboard.skip")}` เป็น `t(settings.language, "insp.close")`; ย้าย `allowMediaPath(inspection.path).catch(() => {})` ไปใน `useEffect(() => { if (!inspection) return; if (inspection.kind === "video" || (inspection.kind === "image" && !inspection.preview_data_url)) { allowMediaPath(inspection.path).catch(() => {}); } }, [inspection?.path, inspection?.kind, inspection?.preview_data_url]);` (ลบที่เรียกใน render)
- `NowPlayingBar.tsx:152`: เปลี่ยน `{settings.scale}` เป็น `{t(settings.language, \`scale.${settings.scale}\` as import("../i18n").TranslationKey)}`
- `App.tsx handleDropPaths`: ก่อนเรียก `importMediaFiles` ให้ทำ

```ts
const library = settings.libraryPath.trim() || (await defaultLibraryPath());
if (!library) throw new Error("No library folder");
const added = await importMediaFiles(media, library);
if (!settings.libraryPath.trim()) updateSettings({ libraryPath: library });
```

(import `defaultLibraryPath` จาก `./api` ที่หัวไฟล์; `updateSettings` มีอยู่แล้ว)
- `i18n.ts`: en `"insp.close": "Close"`, th `"insp.close": "ปิด"`
- `package.json`: scripts เพิ่ม `"test": "bun test"`

- [ ] **Step 3: รันการตรวจ**

Run: `node node_modules/typescript/bin/tsc --noEmit`
Run: `npx --yes bun@1 test`
Run: `node node_modules/vite/bin/vite.js build`
Expected: PASS ทั้งหมด (เทสต์ 4 ไฟล์: settings, onboarding, fps, workshop)

- [ ] **Step 4: Commit**

```bash
git add -A src package.json
git commit -m "chore(ui): remove dead hooks and settings, fix inspector a11y and first-run drop"
```

---

### Task 16: Rename packages and binaries to Furis, fix CI (F5, F17a)

**Skill:** `ponytail` (rename เฉพาะที่จำเป็น) · จบแล้ว `requesting-code-review`

**Files:**
- Modify: `src-tauri/Cargo.toml` (`name = "furis"`, lib `name = "furis_lib"`), `src-tauri/src/main.rs` (`furis_lib::run()`)
- Modify: `crates/iris-daemon/Cargo.toml` (`name = "furis-daemon"`)
- Modify: `.github/workflows/binaries.yml` (paths/names + step `bun test`)
- Modify: `scripts/prepare-sidecar.mjs`, `scripts/measure-usage.ps1`
- Rename: `scripts/iris-memory-watch.ps1` → `scripts/furis-memory-watch.ps1`
- Rename: `packaging/lumora-daemon.service` → `packaging/furis-daemon.service`
- Modify: `crates/iris-core/src/logging.rs:31` (`furis-daemon-{date}.log`)
- Modify: `src-tauri/installer_hooks.nsh` (`$INSTDIR\furis.exe`, `Uninstall\Furis` + legacy `Lumora`, taskkill furis-daemon/lumora-daemon/iris-daemon)
- Modify: `src-tauri/src/import_url.rs` UA `Furis/`, `src-tauri/src/supervisor.rs` ข้อความ "Iris executable" → "Furis executable"
- Modify: `src/settings.ts` ACCENT_PRESETS label `"Iris"` → `"Furis"`

**Interfaces:**
- Consumes: ไม่มี
- Produces: cargo package `furis` (manager) และ `furis-daemon`; binary `furis(.exe)` และ `furis-daemon(.exe)`

- [ ] **Step 1: แก้ Cargo manifests + main.rs**

- `src-tauri/Cargo.toml`: `name = "furis"`, `[lib] name = "furis_lib"` (คง `version = "0.3.0"` จนถึง Task 17)
- `src-tauri/src/main.rs`: `furis_lib::run()`
- `crates/iris-daemon/Cargo.toml`: `name = "furis-daemon"` (description "Furis wallpaper daemon: ...")

- [ ] **Step 2: แก้ CI workflow**

ใน `.github/workflows/binaries.yml`:
- step tests: `run: cargo test -p furis --lib` (เปลี่ยนชื่อ step เป็น "Run manager (furis) library tests")
- เพิ่ม step หลัง `bun run build`:
```yaml
      - name: Run frontend tests
        run: bun test
```
- upload Linux: `target/release/furis`, `target/release/furis-daemon`, `target/release/bundle/deb/*.deb`; artifact name `furis-linux-x86_64`
- upload Windows: `target/release/furis.exe`, `target/release/furis-daemon.exe`, `target/release/bundle/nsis/*.exe`; artifact name `furis-windows-x86_64`

- [ ] **Step 3: แก้ scripts + packaging + logging + hooks**

- `scripts/prepare-sidecar.mjs`: `const args = ["build", "-p", "furis-daemon"];` และข้อความ error "close Furis and furis-daemon"
- `scripts/measure-usage.ps1`: `$Names = @("furis", "furis-daemon")`
- `git mv scripts/iris-memory-watch.ps1 scripts/furis-memory-watch.ps1` แล้วเปลี่ยน `-Name "lumora-daemon"` → `-Name "furis-daemon"` และข้อความ sample
- `git mv packaging/lumora-daemon.service packaging/furis-daemon.service` แล้วแก้:
```ini
Description=Furis live wallpaper
ExecStart=%h/.local/bin/furis-daemon
```
- `crates/iris-core/src/logging.rs`: `format!("furis-daemon-{}.log", date_stamp())`
- `src-tauri/installer_hooks.nsh`:
  - `${If} ${FileExists} "$0\lumora.exe"` → ตรวจ `furis.exe` และ `lumora.exe` (legacy): ใช้ `IfFileExists "$0\furis.exe" ...` + `IfFileExists "$0\lumora.exe" ...` สองเงื่อนไข
  - `ReadRegStr $0 HKCU "...\Uninstall\Lumora" "InstallLocation"` → อ่าน `Uninstall\Furis` ก่อน ถ้าว่างค่อยอ่าน `Uninstall\Lumora`
  - `IrisStopDaemon` เพิ่ม `taskkill.exe /F /IM furis-daemon.exe` (มีอยู่แล้ว) คง lumora-daemon และ iris-daemon ไว้เป็น legacy
- `src-tauri/src/import_url.rs`: `.user_agent(concat!("Furis/", env!("CARGO_PKG_VERSION")))` (ทั้งสองที่ใน `fetch`)
- `src-tauri/src/supervisor.rs`: เปลี่ยนข้อความ "...next to the Iris executable." → "Furis executable"
- `src/settings.ts`: `{ label: "Furis", value: "" }`

- [ ] **Step 4: ตรวจ build/tests**

Run: `cargo check --workspace --offline`
Run: `cargo test --offline --lib`
Run: `cargo test --offline -p furis --lib`
Expected: PASS (ชื่อ package ใหม่ทำงาน)
Run: `node node_modules/vite/bin/vite.js build`
Expected: สำเร็จ

- [ ] **Step 5: ตรวจว่าไม่มีชื่อเก่าหลงเหลือในไฟล์ build/script**

Run: `grep -rn "lumora-daemon\|iris-daemon\|lumora\.exe\|-p lumora" .github scripts packaging src-tauri/installer_hooks.nsh crates/iris-core/src/logging.rs`
Expected: เหลือเฉพาะบรรทัด legacy ที่ตั้งใจเก็บ (taskkill/Uninstall\Lumora)

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "refactor: rename manager and daemon packages to furis/furis-daemon and fix release artifact paths"
```

---

### Task 17: Docs, README, CHANGELOG, version 0.3.1, GitHub page assets (F17b, F19)

**Skill:** `unslop` (หลังร่าง README/CHANGELOG/docs/GitHub copy ก่อน commit) · (optional) `frontend-design` สำหรับ `banner.svg` / `social-preview.png`

**Files:**
- Modify: `README.md` (เขียนใหม่ทั้งหมด), `CHANGELOG.md`, `docs/architecture.md`, `docs/building.md`, `docs/operations.md`, `docs/platforms.md`, `docs/security-model.md`, `docs/ipc.md`, `docs/testing.md`, `docs/formats.md`, `docs/manual-checklist.md`, `Guide.md`, `llms.txt`, `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `.github/ISSUE_TEMPLATE/bug_report.yml`, `.github/ISSUE_TEMPLATE/config.yml`, `.github/ISSUE_TEMPLATE/feature_request.yml`, `.github/PULL_REQUEST_TEMPLATE.md`
- Modify: `gnome-extension/iris-wallpaper@iris/metadata.json`
- Modify: `Cargo.toml` (`[workspace.package] version = "0.3.1"`), `package.json` (`"version": "0.3.1"`), `src-tauri/tauri.conf.json` (`"version": "0.3.1"`)
- Create: `docs/images/banner.svg`, `docs/images/social-preview.png` (1280×640)

**Interfaces:**
- Consumes: ชื่อ package/binary จาก Task 16 (`furis`, `furis-daemon`), artifact จาก workflow
- Produces: หน้า repo GitHub + เอกสารตรงกับโค้ด

- [ ] **Step 1: Bump version สามไฟล์**

`Cargo.toml`: `version = "0.3.1"`; `package.json`: `"version": "0.3.1"`; `src-tauri/tauri.conf.json`: `"version": "0.3.1"`

- [ ] **Step 2: สร้าง `docs/images/banner.svg`**

SVG ขนาด `viewBox="0 0 1280 400"` พื้นหลัง dark gradient (`#0C0E13` → `#1B1230`), วงแสง aurora สีชมพู/ม่วง/ฟ้าแบบเบลอ, ข้อความ `Furis` ตัวหนาสีขาว + `Live wallpaper engine for Windows 11 & Linux` สี `#CBD5E1` + แถวพิล `Rust · wgpu · Tauri v2` (ไม่ใช้ฟอนต์ภายนอก ใช้ `font-family="Segoe UI, Inter, sans-serif"`)

- [ ] **Step 3: สร้าง `docs/images/social-preview.png` (1280×640)**

เรนเดอร์จาก `banner.svg` (ถ้ามี `sharp`/`resvg`/ImageMagick) หรือวาด PNG ด้วยสคริปต์ Node (`sharp` ไม่มีใน repo — ใช้ `npx --yes sharp-cli` หรือถ้าไม่ได้ให้ใช้ `docs/images/studio.png` เป็นภาพตั้งต้น). ตรวจว่าไฟล์มีขนาด 1280×640 px

- [ ] **Step 4: เขียน `README.md` ใหม่** (โครงตามนี้)

1. `<p align="center"><img src="docs/images/banner.svg" alt="Furis banner" width="100%" /></p>`
2. Badges ( shields.io แบบ static + GitHub release + CI `actions/workflows/binaries.yml/badge.svg?branch=main` + license Apache-2.0 + platform Windows 11 | Linux + Rust 1.85+ )
3. ชื่อ + คำอธิบาย 2 ประโยค + ลิงก์ Releases
4. `## ✨ Highlights` — 6 bullet: multi-format (video/GIF/web/scene/.pkg/image), two-process engine (Rust + wgpu 23), native desktop integration (Windows WorkerW / Wayland layer-shell / GNOME extension), bilingual EN/TH UI, power-aware (FPS caps, battery, fullscreen/game pause, deep sleep), privacy (local-only, SSRF-safe HTTPS importer)
5. `## 📸 Screenshots` — ตาราง 2 คอลัมน์ใช้ `docs/images/studio.png`, `displays.png`, `playlist.png`, `settings.png`, `import-url.png` พร้อม caption ภาษาอังกฤษ และโน้ตว่าภาพเป็น UI รุ่นก่อน (จะอัปเดตเมื่อมีภาพใหม่)
6. `## 🚀 Download` — ตาราง `Furis_0.3.1_x64-setup.exe` (Windows 10/11 x64), `Furis_0.3.1_amd64.deb` (Linux x64) + หมายเหตุ SmartScreen/unsigned, ลิงก์ `https://github.com/5456SoDa/Furis-Wallpaper/releases/latest`
7. `## 🧩 Platform support` — ตาราง 4 แถว (Linux wlroots / GNOME Wayland / Windows)
8. `## 🏗 Architecture` — mermaid diagram (manager Tauri ↔ IPC JSON-RPC ↔ furis-daemon ↔ wgpu/FFmpeg/Media Foundation/webview) + repo layout แบบย่อ
9. `## 🛠 Build from source` — prereqs (Rust 1.85+, Bun, Linux libs), `bun install`, `bun run tauri dev`, `bun run sidecar`, commands
10. `## ✅ Verification` — `cargo fmt --all -- --check`, `cargo test --offline --lib`, `cargo test --offline -p furis --lib`, `cargo check --workspace --offline`, `bun run build`, `bun test`
11. `## 🗺 Roadmap` — checklist สั้น ๆ: persistent Safe Mode (done 0.3.1), auto-update, Workshop catalog signing/uninstall, Linux lock/suspend probe, fresh screenshots
12. `## 📚 Documentation` — ตารางเอกสาร (Guide, architecture, building, operations, platforms, formats, ipc, security-model, testing, CHANGELOG)
13. `## 🤝 Contributing & Security` — ชี้ `CONTRIBUTING.md`, `SECURITY.md` (advisory link ใหม่)
14. `## 📄 License` — Apache 2.0 + NOTICE
15. `## 🇹🇭 ภาษาไทย` — สรุปสั้น 6-8 บรรทัด (Furis คืออะไร, ดาวน์โหลดที่ไหน, ฟีเจอร์เด่น, วิธี build, ลิงก์ `Guide.md`)

- [ ] **Step 5: อัปเดต `CHANGELOG.md`**

- แก้บรรทัด "Lumora uses a two-part version: `0.1.x` is a patch line." → "Furis uses SemVer: `0.3.x` is a patch line."
- เพิ่มหัวข้อ `## [0.3.1] - 2026-12-15` เหนือ `## [Unreleased]` (หรือแทนที่) สรุป: F1–F14, F18a, rename เป็น Furis, CI fix, docs/GitHub refresh
- เพิ่ม `## [0.3.0] - 2026-12-15` สรุปสั้น ๆ จาก commit `9f2bffc` (CPU/RAM fixes, deep sleep, EcoQoS, tray + Safe Mode, Workshop Phase 1, rename daemon)

- [ ] **Step 6: อัปเดตเอกสารทั้งหมด**

- แทน `https://github.com/5456SoDa/iris-rust-power-window-11` → `https://github.com/5456SoDa/Furis-Wallpaper` ทุกไฟล์ (รวม `gnome-extension/.../metadata.json`)
- แทนชื่อ `iris-daemon` → `furis-daemon`, `lumora-daemon` → `furis-daemon`, binary `lumora`/`iris` → `furis` ใน `Guide.md`, `docs/*.md`, `llms.txt`, `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, issue templates, PR template (คงชื่อ `iris-wallpaper@iris` UUID และ path `crates/iris-*` ไว้)
- `docs/operations.md`: เปลี่ยน "Version 0.1.3" → "0.3.1", `packaging/furis-daemon.service`, endpoint fallback `/tmp/iris-$UID/iris.sock` (โฟลเดอร์ 0700), ระบุว่า playlist + SetAudio ทำงานทั้ง Linux และ Windows (วิดีโอ Windows ไม่มีเสียง)
- `docs/security-model.md`: แก้ย่อหน้า IPC ให้ตรง (parent dir 0700 เฉพาะ `.../iris/`; fallback อยู่ `/tmp/iris-$UID/`), HTTPS-only import, workshop SHA-256
- `docs/ipc.md`: เพิ่มแถว `set_audio`, `set_playlist`, `advance_playlist`, `get_playlist` ในตาราง Methods + ตัวอย่าง params
- `docs/architecture.md`: "Closing the manager destroys the window and keeps the daemon in the tray"; เพิ่ม `playlist.rs`; อัปเดตตาราง crate (`lumora-daemon` → `furis-daemon`, `iris` → `furis`)
- `docs/building.md`: binary `furis`, `furis-daemon`, `cargo test -p furis --lib`, `bun test`, prereq Bun
- `docs/platforms.md`: ระบุข้อจำกัดวิดีโอ Windows ไม่มีเสียง, GNOME extension ยังชื่อ Iris Wallpaper? → "Furis Wallpaper (UUID iris-wallpaper@iris)"
- `docs/testing.md`: เพิ่ม `bun test`, `cargo test -p furis --lib`
- `docs/manual-checklist.md`: เพิ่มหัวข้อทดสอบ 0.3.1 (สลับภาพนิ่งสองความละเอียด, GIF, mute/playlist บน Linux, tray mute Windows, Safe Mode หลังรีสตาร์ต, Workshop modal Escape/Tab)
- `gnome-extension/iris-wallpaper@iris/metadata.json`: `"name": "Furis Wallpaper"`, description Furis, `"version": 6`, url ใหม่
- `llms.txt`: อัปเดตชื่อ/ลิงก์

- [ ] **Step 7: ตรวจลิงก์/ชื่อเก่า**

Run: `grep -rn "iris-rust-power-window-11\|Lumora_\|lumora-daemon\|iris-daemon" README.md Guide.md llms.txt SECURITY.md CONTRIBUTING.md docs .github gnome-extension`
Expected: ไม่เหลือ (ยกเว้นประวัติใน CHANGELOG หรือหมายเหตุ legacy ที่ระบุชัด)

Run: `grep -n "0.3.1" Cargo.toml package.json src-tauri/tauri.conf.json`
Expected: ทั้งสามไฟล์เป็น `0.3.1`

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "docs: rewrite README and docs for Furis 0.3.1, refresh GitHub page assets, bump version"
```

---

### Task 18: Full verification, push to GitHub, release tag (F19)

**Skill:** `verification-before-completion` (ก่อน Steps 1–4) → `code-review` / `ponytail-review` (ถ้ายังไม่ทำหลัง Task 16) → `finishing-a-development-branch` (หลัง push/tag)

**Files:**
- ไม่มีไฟล์ใหม่ (แก้เฉพาะถ้า fmt/check ไม่ผ่าน)

**Interfaces:**
- Consumes: ทุก task ก่อนหน้า
- Produces: commit บน `origin/main`, tag `v0.3.1` (optional)

- [ ] **Step 1: จัด format และรันชุดตรวจทั้งหมด**

```bash
cargo fmt --all
cargo fmt --all -- --check
cargo test --offline --lib
cargo test --offline -p furis --lib
cargo check --workspace --offline
node node_modules/typescript/bin/tsc --noEmit
npx --yes bun@1 test
node node_modules/vite/bin/vite.js build
```

Expected: ทุกคำสั่งผ่าน; ถ้า `cargo fmt --all` แก้ไฟล์ ให้ `git add -A && git commit -m "style: cargo fmt"`

- [ ] **Step 2: Smoke test โปรแกรมจริงบน Windows**

```bash
cargo build --release -p furis-daemon
node node_modules/@tauri-apps/cli/tauri.js build --no-bundle
```

(หรือ `bun run tauri dev` ถ้ามี Bun) แล้วทดสอบด้วยมือตาม `docs/manual-checklist.md`: เปิดแอป → เลือกภาพ PNG → Apply → ต้องเห็นภาพ (พิสูจน์ F1) → สลับไปภาพความละเอียดอื่น → ไม่ crash → เล่น GIF/MP4 → tray Mute → Playlist 2 รายการ → ปิดหน้าต่างแล้วเปิดใหม่ → ตรวจ Safe Mode marker ไม่ถูกสร้าง

- [ ] **Step 3: ตรวจสถานะ git ก่อน push**

Run: `git status --short` → ต้องว่าง (หรือมีแค่ไฟล์ที่ตั้งใจ)
Run: `git log --oneline -20` → เห็น commit ตาม task

- [ ] **Step 4: Push**

```bash
git push origin main
```

Expected: push สำเร็จ (remote เป็น `https://github.com/5456SoDa/Furis-Wallpaper.git` และ credential manager ทำงานอยู่แล้ว)

- [ ] **Step 5: ตั้งค่าหน้า GitHub repo (ต้องทำผ่าน UI/API เพราะไม่มี `gh` CLI/token ในเครื่อง)**

แจ้งผู้ใช้หรือทำผ่าน `curl` ถ้ามี token:
- **Description:** `Furis — a fast, low-overhead live wallpaper engine for Windows 11 & Linux. Rust · wgpu · Tauri v2.`
- **Website:** `https://github.com/5456SoDa/Furis-Wallpaper/releases/latest`
- **Topics:** `live-wallpaper`, `wallpaper-engine`, `rust`, `wgpu`, `tauri`, `windows-11`, `wayland`, `linux`, `desktop-app`, `react`, `typescript`, `gnome-shell-extension`
- **Social preview:** อัปโหลด `docs/images/social-preview.png`
- ตรวจว่า Issues เปิด, Releases เปิด, default branch = `main`

- [ ] **Step 6: (หลัง CI ผ่าน) push tag เพื่อสร้าง Release**

```bash
git tag v0.3.1
git push origin v0.3.1
```

Expected: workflow `Binaries` รัน test job → linux/windows build → release job แนบ `Furis_0.3.1_x64-setup.exe`, `Furis_0.3.1_amd64.deb`, raw binaries + `SHA256SUMS.txt` เข้า GitHub Release

- [ ] **Step 7: อัปเดต README ถ้าชื่อ asset จริงต่างจากที่เขียน** (แก้เฉพาะชื่อไฟล์ในตาราง Download แล้ว commit + push)

---

### Task 19: Delete unused local files after push (F20)

**Skill:** `verification-before-completion` (Step 4) → `ponytail-audit` (ตรวจซ้ำปิดงาน)

> **⚠️ ต้องขอ confirm จากผู้ใช้ก่อนลบทุกครั้ง** — แสดงรายการด้านล่างพร้อมขนาดไฟล์ แล้วรอคำยืนยัน

**Files:**
- Delete (local, ไม่ tracked): `dist-test/` ทั้งโฟลเดอร์ (`Furis_0.2.0_x64-setup.exe`, `Furis_0.2.0_x64.zip`, `Furis_0.2.0_x64_en-US.msi`, `Furis_0.3.0_windows_x64.zip`, `Furis_0.3.0_x64-setup.exe`, `Furis_0.3.0_x64_en-US.msi`, `SHA256SUMS.txt`)
- Delete (tracked): `Markdown.md`, `design/tokens.json` (ลบโฟลเดอร์ `design/` ถ้าว่าง)
- Delete (generated, local): `dist/`
- Delete (stale artifacts ใน `target/` เท่านั้น): `target/release/{iris-daemon*,lumora-daemon*,lumora*,libiris_daemon*,liblumora_daemon*,iris_daemon.pdb,lumora_daemon.pdb}`, `target/debug/` ไฟล์ชื่อเดียวกัน, `target/x86_64-pc-windows-gnu/` (ถ้ามีและไม่ได้ใช้)
- ห้ามแตะ: `.workbuddy-ai/`, `node_modules/`, `target/` ส่วนอื่น, `src-tauri/binaries/`, `src-tauri/gen/`

**Interfaces:**
- Consumes: Task 18 push สำเร็จ
- Produces: โฟลเดอร์โปรเจกต์สะอาด

- [ ] **Step 1: ยืนยันว่า push สำเร็จและ working tree สะอาด**

Run: `git status --short` และ `git log origin/main -1 --oneline`
Expected: local == remote, ไม่มีไฟล์ค้าง

- [ ] **Step 2: แสดงรายการไฟล์ที่จะลบ + ขนาด และขอ confirm**

Run: `du -sh dist-test Markdown.md design dist 2>/dev/null` และ `ls target/release | grep -E "^(iris|lumora)"`
จากนั้นถามผู้ใช้ยืนยันก่อนลบ

- [ ] **Step 3: ลบตามรายการที่ยืนยัน**

```bash
rm -rf dist-test dist design
git rm Markdown.md
rm -f target/release/iris-daemon* target/release/lumora-daemon* target/release/lumora* target/release/libiris_daemon* target/release/liblumora_daemon* target/release/iris_daemon.pdb target/release/lumora_daemon.pdb
rm -f target/debug/iris-daemon* target/debug/lumora-daemon* target/debug/lumora* target/debug/libiris_daemon* target/debug/liblumora_daemon*
```

- [ ] **Step 4: ตรวจว่าโปรเจกต์ยัง build/ตรวจได้**

Run: `node node_modules/typescript/bin/tsc --noEmit`
Run: `cargo check --workspace --offline`
Expected: PASS (ไม่มีไฟล์ที่ลบถูกอ้างอิง)

- [ ] **Step 5: Commit การลบไฟล์ tracked**

```bash
git add -A
git commit -m "chore: remove stale design spec and tokens duplicated in code"
git push origin main
```

---

## Self-review

- **Spec coverage:** F1→Task 2, F2→Task 3, F3→Task 4, F4→Task 7, F5→Task 16, F6→Task 5, F7→Task 6, F8→Task 8, F9→Task 9, F10/F11→Task 10, F12→Task 11, F13→Task 12, F14→Task 13, F15/F16→Task 15, F17→Task 16+17, F18→Task 14 (Safe Mode) + roadmap (auto-update/Workshop extras/screenshots), F19→Task 17+18, F20→Task 19. ครบทุกข้อ
- **Type consistency:** `PlaylistState` signature ใช้เหมือนกันทั้ง `app.rs` และ `app_windows.rs`; `effective_gain` อยู่ที่ `policy.rs` ทั้งสองฝั่ง; `iris_core::state_dir()` แทน `state_dir()` เดิมทุกที่; `meta_line` เปลี่ยน signature พร้อมแก้ caller ทั้งสองจุด (บรรทัด 889, 939); `WorkshopView.onInstalled` เปลี่ยนเป็น `(path: string) => void` พร้อมแก้ caller ใน `LibraryView`
- **Review Focus:** ครบ 5 ข้อ มีเทสต์ใน Task 2, 3, 4, 6 และการตรวจ CI ใน Task 16/18
- **ข้อควรระวังตอน execute:** (1) `image::GifDecoder::set_limits` ต้องมี `use image::ImageDecoder` (มีอยู่แล้วใน gif_player.rs) (2) `reqwest::Url::host_str()` คืน IPv6 พร้อมวงเล็บ จึงต้องตัดวงเล็บใน `host_for_pinning` ตามที่ระบุ (ไม่ต้องเพิ่ม crate `url`) (3) `WorkshopView` ต้อง import `useFocusTrap` และ `useRef` (4) หลัง rename package ใน Task 16 ให้รัน `cargo check --workspace --offline` เพื่ออัปเดต `Cargo.lock` ก่อนไป task ถัดไป (5) `docs/audits/` และ `docs/superpowers/` ถูก commit ใน Task 1 — ถ้า اجرator เริ่มจาก Task 2 ให้ commit ไฟล์เหล่านี้ก่อน
