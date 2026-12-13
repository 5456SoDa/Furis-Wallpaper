# Lumora — Design System & UI Specification v2.0

> ใช้กับ: Lumora v0.2.0 ขึ้นไป
> Stack: React + TypeScript + Vite (Tauri) ↔ lumora-daemon (Rust · wgpu · Media Foundation)
> หลักการสูงสุด: **สวย ชัด และเบาที่สุด** ทุกการตัดสินใจด้านดีไซน์ต้องผ่านคำถาม "สิ่งนี้ทำให้เครื่องช้าลงไหม?"

---

## สารบัญ

1. หลักการออกแบบ
2. ระบบสี (Color System)
3. เทคนิคการใช้สี
4. ตัวอักษร (Typography)
5. ไอคอน (Iconography)
6. ระยะห่าง กริด และการจัดองค์ประกอบ
7. มุมโค้ง เส้นขอบ และความลึก (Elevation)
8. ปุ่ม (Buttons)
9. ตัวควบคุมฟอร์ม (Form Controls)
10. การเคลื่อนไหว (Motion)
11. โครงหน้าต่าง (App Shell)
12. หน้า Library
13. หน้า Displays
14. หน้า Playlists
15. หน้า Import
16. หน้า Settings
17. Tray, Onboarding, Dialog, Toast และ Empty state
18. การออกแบบให้ใช้ทรัพยากรน้อยที่สุด
19. Accessibility และภาษา
20. Design Tokens (CSS)
21. Checklist ก่อนปล่อยเวอร์ชัน

---

## 1. หลักการออกแบบ

| หลักการ | ความหมาย | ตัวอย่างในโปรแกรม |
|---|---|---|
| **Content first** | วอลเปเปอร์คือพระเอก UI เป็นแค่กรอบ | ภาพย่อใหญ่และสีสด ส่วน UI รอบข้างใช้โทนกลาง |
| **Quiet by default** | ใช้สีเน้นเฉพาะจุดที่ต้องการให้ผู้ใช้ทำ | ทั้งหน้ามีปุ่มสีเน้น (Primary) แค่ 1 ปุ่ม |
| **Honest status** | บอกสถานะจริงพร้อมเหตุผลเสมอ | "Paused · Fullscreen app" |
| **One place, one control** | การตั้งค่าแต่ละอย่างมีที่อยู่เดียว | ตัวควบคุมเสียงมีตัวเดียว |
| **Light as air** | UI ต้องไม่กินเครื่องแม้ตอนเปิดหน้าต่างอยู่ | ไม่มีแอนิเมชันวนซ้ำไม่รู้จบ และไม่ใช้ blur ขนาดใหญ่ |
| **Native feel** | ใช้งานแล้วรู้สึกเหมือนแอปของ Windows 11 | Segoe UI Variable, Mica และสีเน้นของระบบ |

---

## 2. ระบบสี (Color System)

### 2.1 แนวคิด

- สร้างสเกลสีด้วย **OKLCH** เพื่อให้ความสว่างแต่ละขั้นดูเท่ากันทุกเฉดสี
- สีกลาง (Neutral) **ผสมสีฟ้าเล็กน้อย (hue 255, chroma 0.01)** ให้เข้ากับโทนแสงเหนือของแบรนด์ และไม่ดูเป็นสีเทาตาย
- ทุกสีมีชื่อตามหน้าที่ (Semantic token) ห้ามเรียกใช้ค่า HEX ตรง ๆ ในคอมโพเนนต์

### 2.2 สีแบรนด์ — "Aurora"

| Token | HEX | ใช้กับ |
|---|---|---|
| `brand-violet` | `#7C6CF2` | สีเน้นหลัก (Accent เริ่มต้น) |
| `brand-blue` | `#4C8DF6` | จุดกลางของ gradient |
| `brand-teal` | `#2BC4B0` | ปลาย gradient และไฮไลต์รอง |
| `brand-gradient` | `linear-gradient(135deg, #7C6CF2 0%, #4C8DF6 55%, #2BC4B0 100%)` | ใช้ได้ **เฉพาะ** โลโก้, Hero ในหน้า Onboarding, เส้นบอกรายการที่เลือก และแถบความคืบหน้า |

> **กฎ:** ห้ามใช้ gradient กับพื้นหลังขนาดใหญ่ ปุ่มทั่วไป หรือข้อความยาว

### 2.3 สเกลสีกลาง — Dark theme (ธีมหลัก)

| Token | HEX | ใช้กับ |
|---|---|---|
| `neutral-0` | `#07080B` | พื้นหลังลึกสุด (เมื่อปิด Mica) |
| `neutral-50` | `#0C0E13` | พื้นหลังพื้นที่เนื้อหา |
| `neutral-100` | `#11141A` | Sidebar, Top bar และ Now playing bar |
| `neutral-150` | `#161A22` | การ์ดและแผง (Surface 1) |
| `neutral-200` | `#1C212B` | Hover บนการ์ด, ช่องกรอก (Surface 2) |
| `neutral-300` | `#262C38` | เส้นขอบปกติ |
| `neutral-400` | `#363D4B` | เส้นขอบ Hover และเส้นแบ่งที่เด่นขึ้น |
| `neutral-500` | `#5B6375` | ไอคอนที่ปิดใช้งาน |
| `neutral-600` | `#8B94A7` | ข้อความรอง (Muted) |
| `neutral-700` | `#B5BCCA` | ไอคอนปกติ |
| `neutral-800` | `#DDE1E9` | ข้อความหลักบนพื้นหลังรอง |
| `neutral-900` | `#F3F5F8` | หัวข้อ และข้อความสำคัญสุด |

### 2.4 สเกลสีกลาง — Light theme

| Token | HEX |
|---|---|
| `neutral-0` | `#FFFFFF` |
| `neutral-50` | `#F6F7F9` |
| `neutral-100` | `#EFF1F5` |
| `neutral-150` | `#FFFFFF` |
| `neutral-200` | `#F2F4F7` |
| `neutral-300` | `#DCE0E7` |
| `neutral-400` | `#C4CAD5` |
| `neutral-500` | `#9AA2B1` |
| `neutral-600` | `#5C6474` |
| `neutral-700` | `#3D4452` |
| `neutral-800` | `#1F242E` |
| `neutral-900` | `#11141A` |

### 2.5 สีตามความหมาย (Semantic)

| Token | Dark | Light | พื้นหลังอ่อน (Subtle) | ใช้กับ |
|---|---|---|---|---|
| `success` | `#3FB950` | `#1A7F37` | 12% ของสีหลัก | Playing, Running, ดาวน์โหลดเสร็จ |
| `warning` | `#E8A33D` | `#9A6700` | 12% | Paused, ข้อควรระวัง |
| `danger` | `#F2555A` | `#CF222E` | 12% | Clear, Stop, Delete, Error |
| `info` | `#4C9EF5` | `#0969DA` | 12% | คำแนะนำ และข้อมูลทั่วไป |

### 2.6 ชั้นสถานะ (State layers)

ใช้สีเดียวกับข้อความ (`currentColor`) ซ้อนทับด้วยความทึบแสงต่างกัน แทนการกำหนดสีใหม่ทุกสถานะ

| สถานะ | ความทึบของชั้นซ้อน |
|---|---|
| Hover | 6% |
| Pressed | 10% |
| Selected | 14% (ใช้สีเน้นแทน currentColor) |
| Drag-over | 18% (ใช้สีเน้น) |
| Disabled | ทั้งองค์ประกอบมีความทึบ 40% |

```css
.interactive:hover  { background: color-mix(in oklch, currentColor 6%, transparent); }
.interactive:active { background: color-mix(in oklch, currentColor 10%, transparent); }
```

---

## 3. เทคนิคการใช้สี

### 3.1 กฎ 60-30-10

| สัดส่วน | สี | พื้นที่ |
|---|---|---|
| 60% | `neutral-50` / `neutral-100` | พื้นหลัง, Sidebar และแถบต่าง ๆ |
| 30% | `neutral-150` / `neutral-200` + ภาพย่อวอลเปเปอร์ | การ์ด และเนื้อหา |
| 10% | สีเน้น + สีตามความหมาย | ปุ่มหลัก, Toggle, รายการที่เลือก และสถานะ |

### 3.2 ความลึกด้วยความสว่าง แทนเงา

ใน Dark theme ยิ่งชั้นอยู่สูง ยิ่งสว่างขึ้น 1 ขั้น เพราะเงาบนพื้นมืดแทบมองไม่เห็นและทำให้เรนเดอร์ช้า

| ชั้น | สี | ตัวอย่าง |
|---|---|---|
| 0 | `neutral-50` | พื้นที่เนื้อหา |
| 1 | `neutral-150` | การ์ด |
| 2 | `neutral-200` | ช่องกรอกที่อยู่ในการ์ด, Popover |
| 3 | `neutral-200` + เงา 1 ชั้น | Dialog, Context menu |

### 3.3 Ambient tint จากวอลเปเปอร์ที่กำลังเล่น

- daemon คำนวณ **สีเด่น (Dominant color)** ของวอลเปเปอร์**ครั้งเดียว**ตอนสร้างภาพย่อ แล้วเก็บไว้ใน metadata
- UI ใส่ radial gradient จาง ๆ (ความทึบ 8%) ที่มุมบนซ้ายของพื้นที่เนื้อหา เพื่อให้หน้าต่างรู้สึกเชื่อมกับวอลเปเปอร์
- **ไม่เคลื่อนไหว ไม่คำนวณซ้ำ** เปลี่ยนเฉพาะตอนเปลี่ยนวอลเปเปอร์ โดยใช้ transition 400ms
- ปิดได้ใน Settings › Appearance › "Tint window with wallpaper colour"

```css
.content { background:
  radial-gradient(1200px 600px at 0% 0%,
    color-mix(in oklch, var(--ambient) 8%, transparent), transparent 70%),
  var(--neutral-50); }
```

### 3.4 สีเน้นแบบปรับได้

- ค่าเริ่มต้น: ใช้ **สีเน้นของ Windows** (อ่านจาก `UISettings.GetColorValue(Accent)` ผ่าน Tauri)
- ถ้าสีเน้นที่ได้มีคอนทราสต์กับพื้นหลังน้อยกว่า 3:1 ให้ปรับความสว่าง (L ใน OKLCH) อัตโนมัติจนผ่าน
- ข้อความบนปุ่มสีเน้น: คำนวณอัตโนมัติว่าจะใช้สีขาวหรือดำ ตามคอนทราสต์ที่สูงกว่า

### 3.5 สีกับสถานะ — ห้ามใช้สีอย่างเดียว

| สถานะ | จุดสี | ไอคอน | ข้อความ |
|---|---|---|---|
| Playing | เขียว | `play` | Playing |
| Paused | ส้ม | `pause` | Paused · เหตุผล |
| Stopped | เทา | `square` | Stopped |
| Error | แดง | `alert-triangle` | ข้อความผิดพลาดพร้อมวิธีแก้ |

### 3.6 ป้องกันปัญหาตาบอดสี

- สีเขียวกับแดงไม่วางคู่กันโดยไม่มีไอคอนกำกับ
- ทดสอบทุกหน้าด้วยโหมด Deuteranopia และ Protanopia ใน Chrome DevTools

### 3.7 คอนทราสต์ขั้นต่ำ (WCAG 2.2)

| องค์ประกอบ | คอนทราสต์ |
|---|---|
| ข้อความปกติ | ≥4.5:1 |
| ข้อความใหญ่ (≥18px หรือ ≥14px ตัวหนา) | ≥3:1 |
| ไอคอน, เส้นขอบช่องกรอก, Focus ring | ≥3:1 |

---

## 4. ตัวอักษร (Typography)

### 4.1 ฟอนต์

| บทบาท | Windows | Linux | เหตุผล |
|---|---|---|---|
| UI หลัก (ละติน) | **Segoe UI Variable** (มีในระบบ) | **Inter Variable** (บันทึก subset ในแอป) | ฟอนต์ระบบไม่ต้องโหลด จึงไม่เพิ่มแรมหรือเวลาเปิด |
| ภาษาไทย | **Noto Sans Thai Variable** หรือ Leelawadee UI (มีในระบบ) | Noto Sans Thai Variable | หัวกลม อ่านง่ายบนจอ และน้ำหนักเข้ากับ Segoe/Inter |
| ตัวเลขและโค้ด | **Cascadia Mono** (มีใน Windows 11) | JetBrains Mono | ใช้เฉพาะพาธไฟล์, URL และค่า PID |

```css
--font-ui:   "Segoe UI Variable Text", "Segoe UI", "Inter Variable", "Noto Sans Thai", "Leelawadee UI", system-ui, sans-serif;
--font-display: "Segoe UI Variable Display", "Inter Variable", "Noto Sans Thai", system-ui, sans-serif;
--font-mono: "Cascadia Mono", "JetBrains Mono", ui-monospace, monospace;
```

- ฟอนต์ที่บันทึกในแอปต้องเป็น **WOFF2 แบบ subset** (Latin + Thai เท่านั้น) และใช้ `font-display: swap`
- **ห้ามใช้ Google Fonts หรือโหลดฟอนต์จากอินเทอร์เน็ต**

### 4.2 Type scale

อัตราส่วน 1.2 (Minor third) โดยมีขนาดฐาน 14px

| Token | ขนาด | น้ำหนัก | Line-height (ละติน / ไทย) | Letter-spacing | ใช้กับ |
|---|---|---|---|---|---|
| `display` | 32px | 650 | 1.15 / 1.4 | -0.02em | Hero ในหน้า Onboarding |
| `title-lg` | 24px | 600 | 1.25 / 1.45 | -0.01em | ชื่อ Dialog ใหญ่ และหน้าว่าง |
| `title` | 20px | 600 | 1.3 / 1.5 | -0.005em | ชื่อหน้า |
| `section` | 16px | 600 | 1.4 / 1.55 | 0 | หัวข้อการ์ดและกลุ่มการตั้งค่า |
| `body-strong` | 14px | 600 | 1.45 / 1.6 | 0 | ชื่อการตั้งค่า และชื่อวอลเปเปอร์ |
| `body` | 14px | 400 | 1.5 / 1.65 | 0 | ข้อความทั่วไป |
| `caption` | 12px | 400 | 1.4 / 1.6 | 0.005em | คำอธิบาย และข้อมูลเมตา |
| `overline` | 11px | 600 | 1.3 | 0.08em + ตัวพิมพ์ใหญ่ | ป้ายกลุ่มใน Sidebar (เฉพาะภาษาอังกฤษ) |
| `mono` | 12.5px | 400 | 1.5 | 0 | พาธ, URL และตัวเลขเทคนิค |

> ภาษาไทยมีสระบนและล่าง จึงต้องใช้ line-height มากกว่าละติน ตั้งค่าได้ด้วย `:lang(th) { --lh-body: 1.65; }`

### 4.3 กฎการใช้ตัวหนา (Bold)

| ใช้ | ไม่ใช้ |
|---|---|
| ชื่อหน้า หัวข้อการ์ด และชื่อการตั้งค่า | ทั้งประโยคหรือทั้งย่อหน้า |
| ชื่อวอลเปเปอร์ในการ์ดและ Now playing | คำอธิบายใต้การตั้งค่า |
| ตัวเลขสำคัญ เช่น "48 MB" ใน Resource chip | มากกว่า 2 ระดับน้ำหนักในการ์ดเดียว |
| ข้อความบนปุ่ม (น้ำหนัก 600) | — |

- ใช้แค่ 3 น้ำหนัก ได้แก่ **400** (ปกติ), **600** (เน้น) และ **650** (เฉพาะ Display)
- ไม่ใช้ 700–900 เพราะบนจอความหนาแน่นสูงจะดูทึบและหนักเกินไป

### 4.4 กฎการใช้ตัวเอียง (Italic)

- **ภาษาไทยห้ามใช้ตัวเอียง** เพราะฟอนต์ไทยส่วนใหญ่ไม่มีตัวเอียงจริง เบราว์เซอร์จะเอียงภาพเอง ทำให้อ่านยาก
- ภาษาอังกฤษใช้ตัวเอียงได้แค่ 2 กรณี:
  - ค่าที่เป็นตัวอย่าง เช่น placeholder *https://example.com/loop.mp4*
  - ข้อความที่ผู้ใช้พิมพ์ซึ่งถูกยกมาแสดง เช่น No results for *"miku"*
- กรณีอื่นที่ต้องการให้ข้อความดูเบาลง ให้ใช้**สี `neutral-600`** แทนตัวเอียง

### 4.5 ตัวพิมพ์ใหญ่และป้ายกลุ่ม

- `overline` (ตัวพิมพ์ใหญ่ + letter-spacing 0.08em) ใช้เฉพาะเมื่อ UI เป็นภาษาอังกฤษ
- เมื่อ UI เป็นภาษาไทย ให้ใช้ `caption` น้ำหนัก 600 สี `neutral-600` แทน
- ข้อความบนปุ่มใช้ **Sentence case** เช่น "Apply to all displays" ห้ามใช้ ALL CAPS

### 4.6 ตัวเลข

- ใช้ `font-variant-numeric: tabular-nums` กับตัวเลขที่เปลี่ยนค่า เช่น %, MB, fps, เวลา และความคืบหน้า เพื่อไม่ให้ตัวเลขกระโดดไปมา
- แสดงหน่วยด้วยน้ำหนัก 400 สี `neutral-600` และแสดงตัวเลขด้วยน้ำหนัก 600 เช่น **48** MB

### 4.7 การจัดข้อความ

- ชิดซ้ายเสมอ ยกเว้นหน้าว่างและ Onboarding ที่จัดกลาง
- ความกว้างบรรทัดอ่านสบาย: ไม่เกิน 70 ตัวอักษร (`max-width: 68ch`)
- หัวข้อใช้ `text-wrap: balance` และย่อหน้าใช้ `text-wrap: pretty`
- ชื่อยาวตัดด้วย `…` 1 บรรทัด และแสดงชื่อเต็มใน Tooltip
- ภาษาไทยใช้ `word-break: keep-all` ร่วมกับ `overflow-wrap: anywhere` เพื่อไม่ให้ตัดกลางคำ

### 4.8 ลำดับชั้นข้อความในการ์ดการตั้งค่า (ตัวอย่าง)

```
Pause when an app is fullscreen          ← body-strong · neutral-900
Saves GPU while you watch videos or play ← caption · neutral-600
```

---

## 5. ไอคอน (Iconography)

### 5.1 ชุดไอคอน

- ใช้ **Lucide** (`lucide-react`) แบบ import ทีละตัว เพื่อให้ tree-shaking ตัดไอคอนที่ไม่ใช้ออก
- **ห้ามใช้ Icon font** เพราะโหลดไอคอนทั้งชุด กินแรม และแสดงผลเบลอ

| ขนาด | Stroke | ใช้กับ |
|---|---|---|
| 16px | 1.75 | ในปุ่มเล็ก, chip และ badge |
| 20px | 1.75 | Sidebar, ปุ่มปกติ และแถวการตั้งค่า |
| 24px | 1.5 | Top bar และปุ่มเล่นใน Now playing |
| 40–48px | 1.25 | หน้าว่าง และ Onboarding |

### 5.2 กฎการใช้ไอคอน

- ไอคอนวางบนกริด 4px และจัดกึ่งกลางแนวตั้งกับข้อความ
- ช่องว่างระหว่างไอคอนกับข้อความ: 8px (ปุ่มเล็ก 6px)
- สีปกติ: `neutral-700` / Hover: `neutral-900` / Active: สีเน้น
- **รายการที่เลือกใน Sidebar ใช้ไอคอนแบบ fill** (ทำเป็น SVG แยก) ส่วนรายการอื่นใช้แบบเส้น
- ไอคอนที่ใช้เดี่ยว ๆ ต้องมี Tooltip และ `aria-label`

### 5.3 ตารางไอคอนตามหน้าที่

| หน้าที่ | ไอคอน Lucide |
|---|---|
| Library | `layout-grid` |
| Displays | `monitor` |
| Playlists | `list-video` |
| Import | `download` |
| Settings | `settings-2` |
| Apply | `play` |
| Pause / Resume | `pause` / `play` |
| Clear | `square` |
| Next | `skip-forward` |
| Favorite | `star` (เลือกแล้วใช้แบบ fill สี `#F5C542`) |
| Search | `search` |
| Filter / Sort | `sliders-horizontal` / `arrow-down-wide-narrow` |
| Grid / List | `layout-grid` / `list` |
| Folder | `folder` |
| Refresh | `refresh-cw` |
| Volume | `volume-2` / `volume-1` / `volume-x` (ตามระดับ) |
| Video / Image / GIF | `film` / `image` / `images` |
| Scene / Web | `sparkles` / `globe` |
| Fullscreen pause | `maximize` |
| Game pause | `gamepad-2` |
| Battery | `battery-low` |
| Lock | `lock` |
| GPU / Memory | `cpu` / `memory-stick` |
| Warning / Error | `alert-triangle` / `circle-alert` |
| Success | `check-circle-2` |
| Link | `link-2` |
| External | `external-link` |
| More | `more-horizontal` |

### 5.4 ไอคอนโปรแกรมและถาดระบบ

- ไอคอนแอป: ทำเป็น SVG แล้ว export เป็น ICO ขนาด 16, 20, 24, 32, 48, 64 และ 256px
- ไอคอนในถาด: ใช้แบบ **monochrome** 2 ชุด (สำหรับ taskbar สว่างและมืด) พร้อม badge สถานะเล็ก ๆ ที่มุมขวาล่าง (⏸ หรือจุดแดง)

---

## 6. ระยะห่าง กริด และการจัดองค์ประกอบ

### 6.1 Spacing scale (ฐาน 4px)

| Token | ค่า | ใช้กับ |
|---|---|---|
| `space-1` | 4px | ระยะระหว่างไอคอนกับ badge |
| `space-2` | 8px | ระยะระหว่างไอคอนกับข้อความ, ระหว่างปุ่มในกลุ่ม |
| `space-3` | 12px | Padding ของ chip และช่องว่างระหว่างแถวในรายการ |
| `space-4` | 16px | Padding ของการ์ดเล็ก และช่องว่างระหว่างการ์ดใน grid |
| `space-5` | 20px | Padding ของแถวการตั้งค่า |
| `space-6` | 24px | Padding ของการ์ดใหญ่ และขอบพื้นที่เนื้อหา |
| `space-8` | 32px | ระยะระหว่างกลุ่ม Section |
| `space-12` | 48px | ระยะบน-ล่างของหน้าว่าง |

### 6.2 หลักการจัดองค์ประกอบ

- **Proximity:** สิ่งที่เกี่ยวกันใช้ระยะ 8–12px ส่วนสิ่งที่แยกกลุ่มใช้ระยะ 24–32px
- **Alignment:** ทุกอย่างชิดเส้นแนวตั้งเดียวกันที่ขอบซ้ายพื้นที่เนื้อหา (24px)
- **Hierarchy:** แต่ละหน้ามี 1 จุดโฟกัส คือชื่อหน้า → เนื้อหาหลัก → ปุ่มหลัก
- **F-pattern:** วางข้อมูลสำคัญที่ซ้ายบน ส่วนปุ่มที่ใช้บ่อยวางที่ขวาบน (Top bar) และล่าง (Now playing)
- **Whitespace:** อย่าเติมพื้นที่ว่างด้วยข้อมูลที่ไม่จำเป็น

### 6.3 Breakpoints ของหน้าต่าง

| ความกว้าง | Sidebar | Detail panel | คอลัมน์การ์ด |
|---|---|---|---|
| < 1100px | ย่อเหลือ 64px (เฉพาะไอคอน) | Drawer ที่เลื่อนเข้ามาทับ | 2–3 |
| 1100–1440px | 240px | 340px | 3–4 |
| > 1440px | 240px | 380px | 4–6 |

- การ์ดใช้ `grid-template-columns: repeat(auto-fill, minmax(240px, 1fr))`
- ความกว้างสูงสุดของหน้า Settings: 880px จัดกลาง

### 6.4 Z-index

| ชั้น | ค่า |
|---|---|
| เนื้อหา | 0 |
| Sticky header | 10 |
| Drawer | 20 |
| Popover, Context menu | 30 |
| Dialog | 40 |
| Toast | 50 |
| Tooltip | 60 |

---

## 7. มุมโค้ง เส้นขอบ และความลึก

| Token | ค่า | ใช้กับ |
|---|---|---|
| `radius-xs` | 4px | Badge และ checkbox |
| `radius-sm` | 6px | ปุ่ม ช่องกรอก และ chip |
| `radius-md` | 10px | การ์ด และ Popover |
| `radius-lg` | 14px | แผงใหญ่ และ Dialog |
| `radius-full` | 999px | Toggle, Avatar และจุดสถานะ |

- **กฎมุมซ้อน:** มุมด้านใน = มุมด้านนอก − padding เช่น การ์ดมุม 10px และ padding 4px ภาพย่อด้านในใช้มุม 6px
- **เส้นขอบ:** 1px `neutral-300` เมื่อ Hover เปลี่ยนเป็น `neutral-400`
- **เงา:** ใช้เฉพาะชั้น 3 (Dialog และ Menu) และใช้เงาเดียว ไม่ซ้อนหลายชั้น

```css
--shadow-overlay: 0 12px 32px -8px rgb(0 0 0 / 0.5);
```

---

## 8. ปุ่ม (Buttons)

### 8.1 โครงสร้างปุ่ม

```
┌──────────────────────────────┐
│  [icon 16]  ข้อความ   [⌘ hint] │   padding: 0 14px · gap: 8px · radius: 6px
└──────────────────────────────┘
```

### 8.2 ขนาด

| ขนาด | ความสูง | Padding แนวนอน | ข้อความ | ไอคอน | ใช้กับ |
|---|---|---|---|---|---|
| `sm` | 28px | 10px | 12px / 600 | 14px | ในการ์ด และ Toast |
| `md` | 34px | 14px | 14px / 600 | 16px | ค่าเริ่มต้น |
| `lg` | 40px | 18px | 14px / 600 | 18px | ปุ่มหลักใน Detail panel และ Dialog |

> พื้นที่คลิกขั้นต่ำ 28×28px และปุ่มไอคอนอย่างเดียวต้องเป็นสี่เหลี่ยมจัตุรัส

### 8.3 ประเภท

| ประเภท | พื้นหลัง | ข้อความ | เส้นขอบ | ใช้เมื่อ |
|---|---|---|---|---|
| **Primary** | สีเน้น | `on-accent` | ไม่มี | การกระทำหลัก 1 อย่างต่อหน้า เช่น Apply, Download |
| **Secondary** | `neutral-200` | `neutral-900` | `neutral-300` | การกระทำรอง เช่น Change, Add to playlist |
| **Ghost** | โปร่งใส | `neutral-800` | ไม่มี | แถบเครื่องมือ และการกระทำในรายการ |
| **Danger** | โปร่งใส | `danger` | `danger` 40% | Clear, Stop (Hover แล้วพื้นเป็น `danger` 12%) |
| **Danger solid** | `danger` | ขาว | ไม่มี | เฉพาะปุ่มยืนยันใน Dialog ลบหรือหยุด |
| **Icon** | โปร่งใส | `neutral-700` | ไม่มี | Favorite, More และ Close |
| **Link** | โปร่งใส | สีเน้น | ไม่มี | ลิงก์ในข้อความ (ขีดเส้นใต้ตอน Hover) |

### 8.4 สถานะ

| สถานะ | Primary | Secondary | Ghost |
|---|---|---|---|
| Default | สีเน้น | `neutral-200` | โปร่งใส |
| Hover | สีเน้น สว่างขึ้น 6% (OKLCH L +0.04) | ชั้นซ้อน 6% | ชั้นซ้อน 6% |
| Pressed | สีเน้น มืดลง (L −0.04) + `scale(0.98)` | ชั้นซ้อน 10% | ชั้นซ้อน 10% |
| Focus-visible | Ring 2px สีเน้น + ระยะห่าง 2px | เหมือนกัน | เหมือนกัน |
| Disabled | ความทึบ 40% และ `cursor: not-allowed` | เหมือนกัน | เหมือนกัน |
| Loading | ซ่อนข้อความ แสดง Spinner 16px และคงความกว้างเดิม | เหมือนกัน | เหมือนกัน |

### 8.5 กฎการใช้ปุ่ม

- **ทั้งหน้ามีปุ่ม Primary ได้แค่ 1 ปุ่ม**
- ข้อความบนปุ่มขึ้นต้นด้วยคำกริยา และบอกผลที่จะเกิดขึ้น เช่น "Apply to Display 1" แทน "OK"
- ใน Dialog วางปุ่มยกเลิกไว้ซ้าย ปุ่มยืนยันไว้ขวา
- ปุ่มอันตรายต้องอยู่แยกจากปุ่มที่ใช้บ่อย ห่างกันอย่างน้อย 16px หรืออยู่หลังเส้นแบ่ง
- **ห้ามมีปุ่มที่ไม่มีข้อความหรือไอคอน** (แก้บั๊กปุ่มว่างในช่อง FPS)

### 8.6 ปุ่มรูปแบบพิเศษ

| ปุ่ม | รายละเอียด |
|---|---|
| **Segmented** | กลุ่มตัวเลือกในกรอบเดียว พื้น `neutral-100` ตัวที่เลือกเป็น "เม็ด" สี `neutral-200` พร้อมขอบ 1px ซึ่งเลื่อนไปด้วย `transform` 150ms |
| **Split button** | "Apply ▾" ฝั่งซ้ายใช้ Apply ไปจอที่เลือก ฝั่งขวาเปิดเมนูเลือกจอ |
| **Toggle button** | เช่น Favorite ★ ตอนเลือกแล้วใช้ไอคอนแบบ fill พร้อมสี และมี `aria-pressed` |
| **FAB** | ไม่ใช้ เพราะไม่ใช่รูปแบบของ Windows |

---

## 9. ตัวควบคุมฟอร์ม (Form Controls)

| ตัวควบคุม | สเปก |
|---|---|
| **Text input** | สูง 34px · พื้น `neutral-200` · ขอบ 1px `neutral-300` · ตอน Focus: ขอบสีเน้น + ring 3px สีเน้น 20% · มีไอคอนนำหน้า 16px · ข้อความ error สี `danger` 12px ใต้ช่อง |
| **Toggle** | 40×22px · ปุ่มกลม 16px · ปิด: พื้น `neutral-400` / เปิด: สีเน้น · เลื่อนด้วย `transform` 150ms · มี `role="switch"` · คลิกได้ทั้งแถว |
| **Slider** | ราง 4px · ส่วนที่เติมเป็นสีเน้น · ปุ่มจับ 16px ขอบขาว 2px · แสดงค่าแบบ tabular-nums ชิดขวา · กดลูกศรเพื่อปรับทีละขั้น ถ้ากด Shift ปรับทีละ 10 |
| **Volume control** | ไอคอนลำโพง (กดเพื่อ Mute) + Slider · ตอน Mute แถบเป็นสีเทาจางแต่ยังเห็นระดับเดิม · ไอคอนเปลี่ยนเป็น `volume-x` |
| **Select / Dropdown** | ใช้หน้าตาแบบ Secondary button + `chevron-down` · เมนูเป็น Popover ชั้น 3 |
| **Number input** | ช่องกรอก + หน่วยต่อท้าย เช่น "fps" สี `neutral-600` · กำหนด min/max ชัด |
| **Checkbox** | 16px · radius 4px · เลือกแล้วพื้นเป็นสีเน้นพร้อมเครื่องหมาย ✓ |
| **Filter chip** | สูง 28px · radius เต็ม · เลือกแล้วใช้พื้นสีเน้น 14% + ข้อความสีเน้น · ตัวเลขนับเป็น `caption` สี `neutral-600` |
| **Color swatch** | วงกลม 24px · เลือกแล้วมี ring 2px ระยะห่าง 2px · ช่องแรกคือ "Windows accent" |

---

## 10. การเคลื่อนไหว (Motion)

### 10.1 ระยะเวลาและ easing

| Token | ค่า | ใช้กับ |
|---|---|---|
| `dur-fast` | 100ms | Hover และ Pressed |
| `dur-base` | 150ms | Toggle, Segmented และ Tooltip |
| `dur-slow` | 220ms | Drawer, Dialog และ Toast |
| `dur-ambient` | 400ms | เปลี่ยนสี Ambient tint |
| `ease-out` | `cubic-bezier(0.2, 0, 0, 1)` | สิ่งที่เข้ามา |
| `ease-in` | `cubic-bezier(0.4, 0, 1, 1)` | สิ่งที่ออกไป |

### 10.2 กฎเพื่อประสิทธิภาพ

- แอนิเมชันได้**เฉพาะ `transform` และ `opacity`** เท่านั้น เพราะเบราว์เซอร์ส่งให้การ์ดจอประมวลผลได้โดยไม่ต้องคำนวณ layout ใหม่
- **ห้ามแอนิเมชัน** `width`, `height`, `top`, `left`, `box-shadow`, `filter` และ `backdrop-filter`
- **ห้ามมีแอนิเมชันวนไม่รู้จบ** ยกเว้น Spinner ขณะโหลด ซึ่งต้องหยุดทันทีเมื่อโหลดเสร็จ
- ไม่ใช้ Skeleton shimmer ให้ใช้ Skeleton แบบสีพื้นนิ่งแทน
- เมื่อผู้ใช้เปิด `prefers-reduced-motion` ให้ระยะเวลาทั้งหมดเป็น 0ms
- เมื่อหน้าต่างถูกย่อหรือซ่อน แอนิเมชันทั้งหมดต้องหยุด (`document.hidden`)

---

## 11. โครงหน้าต่าง (App Shell)

### 11.1 ภาพรวม

```
┌───────────────────────────────────────────────────────────────────────────┐
│ ◆ Lumora                                                   ─   ▢   ✕     │ Title bar 32px (Mica)
├──────────────┬────────────────────────────────────────────────────────────┤
│ ◆ Lumora     │ Library                     [▭ Display 1 ▾] [◔ 48 MB · 2%] [▶ Apply] │ Top bar 56px
│ Live wallpaper├────────────────────────────────────────────────────────────┤
│              │                                                            │
│ ▦ Library  ▌ │                                                            │
│ ▭ Displays 2 │                     Content area                           │
│ ≡ Playlists  │              (พื้น neutral-50 + Ambient tint)               │
│ ⭳ Import     │                                                            │
│              │                                                            │
│              │                                                            │
│ ─────────    │                                                            │
│ ⚙ Settings   │                                                            │
│ ┌──────────┐ ├────────────────────────────────────────────────────────────┤
│ │● Running │ │ [thumb] ● Playing  Elaina – Blade Wandering   🔈━━○  ⏸  ⏹ │ Now playing 64px
│ └──────────┘ │         Video · Display 1 · Fill                            │
└──────────────┴────────────────────────────────────────────────────────────┘
```

### 11.2 Title bar

- สูง 32px · ใช้ฉากหลัง Mica (ผ่าน `window-vibrancy`) ซึ่ง Windows เป็นคนวาด จึงแทบไม่เพิ่มภาระ
- ไอคอนแอป 16px + "Lumora" (`caption` 600)
- ปุ่มควบคุมหน้าต่างใช้ปุ่มของ Windows เพื่อรองรับ Snap Layouts
- ลากย้ายหน้าต่างได้ด้วย `data-tauri-drag-region`

### 11.3 Sidebar

| ส่วน | สเปก |
|---|---|
| ความกว้าง | 240px / ย่อเหลือ 64px · ปุ่ม `«` ขวาบน · จำสถานะที่ผู้ใช้เลือกไว้ |
| พื้นหลัง | `neutral-100` + เส้นขอบขวา 1px `neutral-300` |
| โลโก้ | ไอคอน 28px (gradient) + "Lumora" (`section` 600) + "Live wallpaper" (`caption` สี `neutral-600`) |
| รายการเมนู | สูง 36px · padding 0 12px · ไอคอน 20px · ข้อความ `body` 500 |
| รายการที่เลือก | พื้นสีเน้น 14% · ข้อความสีเน้น · ไอคอนแบบ fill · เส้นแนวตั้ง 3px ที่ขอบซ้ายเป็น `brand-gradient` |
| Badge ตัวเลข | ชิดขวา · `caption` 600 · พื้น `neutral-200` · radius เต็ม |
| กลุ่ม | "WORKSPACE" (`overline`) และเส้นแบ่งก่อน Settings |
| การ์ด Engine | ล่างสุด · พื้น `neutral-150` · radius 10px · จุดสถานะ 8px + "Running" (`body-strong`) + "2 displays · 48 MB" (`caption`) · คลิกแล้วเปิด Popover |

**Popover ของการ์ด Engine:**

```
● Running                          v0.2.0
GPU     NVIDIA RTX 3060 (DX12)
Memory  42 MB engine · 6 MB UI
Uptime  3h 12m
[↻ Restart]            [Open logs]
```

### 11.4 Top bar

| ส่วน | สเปก |
|---|---|
| ชื่อหน้า | `title` 20/600 + คำอธิบาย `caption` สี `neutral-600` |
| Display picker | ปุ่ม Secondary: `monitor` + "Display 1" + `chevron-down` · เมนูแสดง "Display 1 · 2560×1440 · 144Hz · Primary" |
| Resource chip | `cpu` 16px + "**48** MB · **2**%" (tabular-nums) · Hover แล้วแสดง Tooltip แยกค่า Engine / UI / GPU · **แสดงเฉพาะค่าของ Lumora** |
| Pause chip | แสดงเฉพาะตอนหยุดอยู่ · พื้น `warning` 12% + ข้อความ `warning` + ไอคอนตามเหตุผล เช่น `gamepad-2` "Paused · Game running" |
| ปุ่มหลัก | Primary ตามหน้า (Library = Apply, Playlists = New playlist) |

### 11.5 Now playing bar

| ส่วน | สเปก |
|---|---|
| พื้นหลัง | `neutral-100` + เส้นขอบบน 1px |
| ภาพย่อ | 64×36px · radius 4px |
| สถานะ | Badge: จุด + "Playing" (`caption` 600) พื้น `success` 12% |
| ชื่อ | `body-strong` ชื่อที่อ่านง่าย (ตัดนามสกุลและแปลง `-`/`_` เป็นช่องว่าง) |
| ข้อมูลเมตา | `caption` สี `neutral-600`: "Video · Display 1 · Fill · 1×" |
| ด้านขวา | Volume control → ปุ่ม Pause (Secondary) → ปุ่ม Clear (Danger ghost) |
| หลายวอลเปเปอร์ | "2 wallpapers playing ▾" คลิกเพื่อดูรายการแยกตามจอ |

---

## 12. หน้า Library

### 12.1 โครงหน้า

```
┌──────────────────────────────────────────────────────┬──────────────────┐
│ ┌──────────────────────────────┐                     │ NOW PLAYING      │
│ │ 🔍 Search wallpapers     ⌘F  │  [Sort: Recent ▾] [▦|≡] │ ┌──────────────┐ │
│ └──────────────────────────────┘                     │ │   preview    │ │
│ (All 12) (Videos 8) (Images 3) (Web 1) (★ Favorites) │ └──────────────┘ │
│ 📁 Pictures › Lumora                   [Change] [↻] │ Elaina – Blade   │
├──────────────────────────────────────────────────────┤ Video · 4K · 0:24│
│ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐          │                  │
│ │●Active │ │        │ │        │ │      ⚠ │          │ APPLY TO         │
│ │ thumb  │ │ thumb  │ │ thumb  │ │ thumb  │          │ [Display 1 ▾]    │
│ │🎞 4K   │ │🎞 HD   │ │🖼      │ │🌐      │          │ Scaling [Fill|…] │
│ ├────────┤ ├────────┤ ├────────┤ ├────────┤          │ Speed  ━━○━ 1.0× │
│ │Name  ☆ │ │Name  ★ │ │Name  ☆ │ │Name  ☆ │          │                  │
│ │0:24·38MB│ │0:30·22MB│ │5 MB    │ │Web     │          │ [▶ Apply ▾]      │
│ └────────┘ └────────┘ └────────┘ └────────┘          │                  │
└──────────────────────────────────────────────────────┴──────────────────┘
```

### 12.2 แถบเครื่องมือ

| องค์ประกอบ | สเปก |
|---|---|
| ช่องค้นหา | กว้าง 320px · ไอคอน `search` · คีย์ลัด `Ctrl+F` และ `/` แสดงเป็น kbd chip ชิดขวา · ค้นหาหลังพิมพ์หยุด 150ms (debounce) |
| ตัวกรอง | Filter chip · **แสดงเฉพาะประเภทที่มีรายการ** · ★ Favorites ใช้เป็นตัวกรองแยก |
| Sort | Recently added · Recently used · Name · Size · Type |
| สลับมุมมอง | Segmented ไอคอน `layout-grid` / `list` |
| Breadcrumb | ไอคอน `folder` + พาธแบบย่อ (`mono` 12.5px) · คลิกแต่ละส่วนได้ · ปุ่ม Change (Secondary sm) และ Refresh (Icon) |

### 12.3 การ์ดวอลเปเปอร์ (Grid)

```
┌────────────────────────────┐  radius 10px · พื้น neutral-150 · ขอบ 1px neutral-300
│┌──────────────────────────┐│
││ ● Active · D1        ⚠   ││  ภาพย่อ 16:9 · radius 6px
││                          ││
││ 🎞 Video · 4K             ││  Badge: พื้นดำ 60% · ข้อความขาว · caption 600
│└──────────────────────────┘│
│ Elaina – Blade Wandering ☆ │  body-strong · ตัดด้วย … · Favorite เป็น Icon button
│ 0:24 · 38 MB               │  caption · neutral-600 · tabular-nums
└────────────────────────────┘
```

| สถานะ | การแสดงผล |
|---|---|
| Default | ตามแบบ |
| Hover | ขอบ `neutral-400` · ภาพย่อ `scale(1.02)` ภายในกรอบ · ปุ่ม ▶ (Primary icon 32px) โผล่ที่มุมขวาล่างของภาพ |
| Hover ค้าง 400ms (เฉพาะวิดีโอ) | เล่นคลิปพรีวิว 3 วินาที (WebP แบบเคลื่อนไหวขนาด 320px ที่ daemon สร้างไว้) **เล่นได้ครั้งละการ์ดเดียว** |
| Selected | ขอบ 2px สีเน้น + พื้นสีเน้น 6% |
| Active | Badge "● Active · D1" สีเขียว |
| Error | ไอคอน ⚠ มุมขวาบน · ภาพย่อลดความอิ่มสีลง 60% |
| Focus | Focus ring 2px |

### 12.4 มุมมอง List

| คอลัมน์ | ความกว้าง |
|---|---|
| ภาพย่อ 64×36 + ชื่อ | ยืดได้ |
| ประเภท | 96px |
| ความละเอียด | 96px |
| ความยาว | 72px |
| ขนาดไฟล์ | 80px (ชิดขวา) |
| ★ / ⋯ | 72px |

- แถวสูง 48px · Hover ใช้ชั้นซ้อน 6% · Header sticky

### 12.5 Detail panel

**สถานะ A: ยังไม่ได้เลือกรายการ** → แสดง Now playing (ตามโครงหน้าด้านบน)

**สถานะ B: เลือกรายการแล้ว**

```
┌────────────────────────────┐
│        preview (16:9)      │  เล่นได้ด้วยปุ่ม ▶ ตรงกลาง
└────────────────────────────┘
Hatsune Miku – Room                    title 20/600
🎞 Video · 1920×1080 · 60 fps · H.264    caption
0:30 · 22 MB · Added 2 days ago
#anime  #room  [+ tag]                  chip sm
─────────────────────────────
APPLY TO      [▭ Display 1 ▾]
Scaling       [Fill|Fit|Stretch|Center]
Speed         ━━━━○━━━  1.0×
Volume        🔈 ━━━○━  60%
              Using your default · Reset
─────────────────────────────
PROPERTIES                              สร้างจาก manifest.json
Tint          ● #7C6CF2
Particles     ━━○━━━  40
─────────────────────────────
[▶ Apply to Display 1 ▾]  (Primary lg เต็มความกว้าง)
[+ Playlist]  [📁 Show in folder]  [⋯]
```

- ค่าที่บันทึกแยกต่อวอลเปเปอร์ให้แสดงจุดสีเน้นเล็ก ๆ ข้างชื่อการตั้งค่า เพื่อบอกว่าต่างจากค่าเริ่มต้น
- ถ้าไฟล์มีปัญหา ให้แสดง Callout สี `warning` ใต้ภาพพรีวิว พร้อมปุ่มแก้ไข

### 12.6 การลากไฟล์มาวาง

- Overlay เต็มพื้นที่เนื้อหา: พื้นสีเน้น 10% + เส้นขอบประ 2px สีเน้น + ไอคอน `download` 48px + "Drop to add to your library" (`title`)
- ระหว่างคัดลอกให้แสดง Toast พร้อมแถบความคืบหน้า และเลื่อนไปไฮไลต์การ์ดใหม่ (ขอบสีเน้นที่ค่อย ๆ จางใน 1.5 วินาที)

### 12.7 Context menu (คลิกขวา)

```
▶ Apply to            ▸  Display 1 / Display 2 / All displays
☆ Add to favorites
≡ Add to playlist     ▸
─────────────
📁 Show in folder
✎ Rename                    F2
─────────────
✕ Remove from library       Del
🗑 Delete file…              Shift+Del   (สี danger)
```

### 12.8 หน้าว่าง

| สถานะ | ไอคอน | หัวข้อ | คำอธิบาย | ปุ่ม |
|---|---|---|---|---|
| คลังว่าง | `images` 48px | Your library is empty | Drop videos or images here, or import from a link. | [Add files] (Primary) [Import from URL] |
| ค้นหาไม่เจอ | `search` | No results for *"miku"* | Try a different word or clear filters. | [Clear search] |
| ไม่พบโฟลเดอร์ | `folder-x` | Library folder not found | It may have been moved or renamed. | [Choose folder] [Reset to default] |

---

## 13. หน้า Displays

```
┌──────────────────────────────────────────────────────────────┐
│ Mode   [Per display | Span across | Same on all]              │
│                                                              │
│   ┌──────────────┐ ┌────────────────────────┐                │  ผังจอตามตำแหน่งและสัดส่วนจริง
│   │  [thumb]     │ │      [thumb]           │                │  พื้น neutral-100 · ลายจุดจาง
│   │      1       │ │          2 ★           │                │  ★ = Primary
│   └──────────────┘ └────────────────────────┘                │
└──────────────────────────────────────────────────────────────┘

┌ Display 2 · Primary ─────────────────────────────────────────┐
│ LG 27GP850 · 2560×1440 · 165 Hz · 125%                       │
│ ┌──────────┐  Elaina – Blade Wandering                       │
│ │  thumb   │  ● Playing · Video · Fill · 1×                  │
│ └──────────┘  [Change wallpaper] [Clear this display]        │
│                                                              │
│ Scaling        [Fill ▾]                                      │
│ Frame rate     [Match display (60) ▾]                        │
│ Pause rules    Use global settings ▾                         │
└──────────────────────────────────────────────────────────────┘
```

| องค์ประกอบ | สเปก |
|---|---|
| ผังจอ | วาดด้วย SVG เดียว (ไม่ใช่ div หลายชั้น) · จอที่เลือกมีขอบ 2px สีเน้น · ตัวเลขจอ `title` 600 พร้อมเงาข้อความบนภาพย่อ |
| Span across | แสดงภาพเดียวครอบทุกจอในผัง |
| ชื่อจอ | ชื่อรุ่นจาก EDID ถ้าไม่มีใช้ "Display N" · **ไม่แสดง `\\.\DISPLAY1`** |
| เสียบ/ถอดจอ | Toast: "Display 2 connected · Restored your last wallpaper" |

---

## 14. หน้า Playlists

```
┌──────────────────┬──────────────────────────────────────────────┐
│ PLAYLISTS        │ Chill rotation                [▶ Play] [⋯]   │
│ ▌Chill rotation 6│ 6 wallpapers · 3 min total                    │
│  Night mode    3 │                                              │
│                  │ Change every  [15 min ▾]   Order [Shuffle ▾]   │
│ [+ New playlist] │ Apply to      [All displays ▾]                │
│                  │ Schedule      [19:00] → [06:00]   [●]         │
│                  │ ──────────────────────────────────────────── │
│                  │ ⋮⋮ 1 [thumb] Elaina – Blade        0:24   ✕  │
│                  │ ⋮⋮ 2 [thumb] Shiroko – Skyfall     0:30   ✕  │
│                  │ [+ Add from library]                          │
└──────────────────┴──────────────────────────────────────────────┘
```

- รายการ Playlist ด้านซ้ายกว้าง 240px ใช้สไตล์เดียวกับ Sidebar
- ลากเรียงด้วยจุดจับ `grip-vertical` (ใช้ dnd-kit ที่ขยับด้วย transform เท่านั้น)
- Playlist ที่กำลังเล่นแสดง Badge "● Playing" และแถบความคืบหน้าบาง 2px ใต้รายการที่กำลังเล่น (อัปเดตทุก 1 วินาทีเฉพาะตอนหน้าต่างเปิดอยู่)
- ตัวจับเวลาอยู่ใน daemon และไม่นับเวลาระหว่างที่วอลเปเปอร์หยุดอยู่

---

## 15. หน้า Import

### 15.1 แท็บ

`[ ⭳ Files ]  [ 🔗 URL ]` (Segmented ขนาด md)

### 15.2 แท็บ Files

```
┌──────────────────────────────────────────────────────┐
│                                                      │  เส้นประ 2px neutral-400
│                     ⭳  (48px)                         │  radius 14px · สูง 240px
│          Drop videos, GIFs or images here            │
│      MP4 · WebM · MOV · MKV · GIF · PNG · JPG        │  caption
│                                                      │
│          [Choose files]   [Choose folder]            │
└──────────────────────────────────────────────────────┘
When adding:  (●) Copy into library   ( ) Use files where they are
```

### 15.3 แท็บ URL

```
Paste a direct link to an image or video
┌─────────────────────────────────────────────┐ ┌────────────┐
│ 🔗 https://example.com/loop.mp4              │ │ ⭳ Download │
└─────────────────────────────────────────────┘ └────────────┘
✓ Looks like an MP4 video                     ← success caption (ตรวจขณะพิมพ์)
Saves to  📁 Pictures › Lumora › Imports       [Change]

DOWNLOADS                                         [Clear finished]
┌───────────────────────────────────────────────────────────────┐
│ 🎞 loop.mp4                               12.4 / 16 MB · 2.1 MB/s│
│ ████████████████████░░░░░  78%                       [Cancel] │  แถบความคืบหน้า brand-gradient
├───────────────────────────────────────────────────────────────┤
│ 🎞 sky.webm         ✓ Added to library          [Apply] [Show]│
├───────────────────────────────────────────────────────────────┤
│ 🌐 page.html        ✕ This link opens a web page, not a file  │  danger
│                                              [Retry] [Dismiss]│
└───────────────────────────────────────────────────────────────┘

▸ What links work?                            ← พับไว้
```

- **บันทึกไฟล์ลง `<library>/Imports`** เพื่อให้ขึ้นใน Library ทันที
- เมื่อผู้ใช้กด `Ctrl+V` ในหน้าต่างใดก็ได้และคลิปบอร์ดมี URL ให้เปิดแท็บนี้พร้อมวาง URL ให้เลย
- ข้อกำหนดความปลอดภัย (HTTPS, ≤512 MB, ตรวจ redirect และบล็อกเครือข่ายภายใน) อยู่ในส่วนที่พับไว้ และเขียนให้อ่านง่าย

---

## 16. หน้า Settings

### 16.1 โครงหน้า

```
┌────────────────┬─────────────────────────────────────────────┐
│ 🔍 Search       │ Performance                                 │  title
│                │ Control how much your PC works for Lumora.  │  caption
│ General        │ ┌─────────────────────────────────────────┐ │
│ Appearance     │ │ Frame rate limit                [60 ▾]  │ │  SettingRow
│ Playback       │ │ Higher looks smoother, uses more GPU.   │ │
│ ▌Performance   │ ├─────────────────────────────────────────┤ │
│ Auto-pause     │ │ ...                                     │ │
│ Desktop        │ └─────────────────────────────────────────┘ │
│ Advanced       │                                             │
│ About          │                                             │
└────────────────┴─────────────────────────────────────────────┘
```

- เมนูย่อยซ้ายกว้าง 200px · เนื้อหากว้างสูงสุด 880px
- **SettingRow:** padding 16px 20px · ชื่อ `body-strong` + คำอธิบาย `caption` สี `neutral-600` · ตัวควบคุมชิดขวาและกึ่งกลางแนวตั้ง · แถวคั่นด้วยเส้น 1px
- ช่องค้นหาการตั้งค่าจะไฮไลต์แถวที่ตรงกันด้วยพื้นสีเน้น 10% ซึ่งจางหายใน 1.5 วินาที
- **บันทึกทันทีเมื่อเปลี่ยนค่า** (ไม่มีปุ่ม Save) และแสดง "Saved" ✓ จาง ๆ ข้างตัวควบคุม 1 วินาที

### 16.2 General

| ชื่อ | คำอธิบาย | ตัวควบคุม | ค่าเริ่มต้น |
|---|---|---|---|
| Language | Changes the app language right away. | Segmented: English / ไทย | ตามระบบ |
| Start with Windows | Lumora opens quietly in the tray after you sign in. | Toggle | On |
| When I close the window | Keep running in the tray or quit completely. | Select | Keep running in tray |
| Library folder | Where your wallpapers are stored. | พาธ (`mono`) + [Change] + [Reset to default] | `Pictures\Lumora` |

### 16.3 Appearance

| ชื่อ | ตัวควบคุม | ค่าเริ่มต้น |
|---|---|---|
| Theme | Segmented พร้อมภาพย่อเล็ก: System / Light / Dark | System |
| Accent colour | Windows accent + 8 swatch + Custom | Windows accent |
| Mica background | Toggle | On |
| Tint window with wallpaper colour | Toggle | On |
| Reduce motion | Toggle | ตามระบบ |
| Compact mode | Toggle (ลดความสูงแถวและ padding ลง 25%) | Off |

### 16.4 Playback

| ชื่อ | ตัวควบคุม | ค่าเริ่มต้น |
|---|---|---|
| Default scaling | Segmented: Fill / Fit / Stretch / Center พร้อมไอคอนแสดงลักษณะ | **Fill** |
| Default speed | Slider 0.25×–2× | 1× |
| Loop videos and animations | Toggle | On |
| Wallpaper sound | Volume control (ตัวเดียว) | Muted · 50% |
| Lower volume when other apps play sound | Toggle | On |
| Audio-reactive scenes | Toggle + คำอธิบาย "Listens to system audio. Uses a little more CPU." | Off |

### 16.5 Performance

| ชื่อ | คำอธิบาย | ตัวควบคุม | ค่าเริ่มต้น |
|---|---|---|---|
| Frame rate limit | Higher looks smoother but uses more GPU. | Segmented: 24 / 30 / **60** / Match display / Custom | 60 |
| Render quality | Lower uses less GPU. The picture may look softer. | Segmented: 100% / 75% / 50% | 100% |
| Graphics card | Choose which GPU draws your wallpaper. | Select: Auto / High performance / Power saving | Auto |
| Hardware video decoding | Uses your GPU's video engine. Turn off only if videos glitch. | Toggle | On |
| Efficiency mode | Tells Windows to run Lumora at low priority. | Toggle | **On** |

- เลือก Custom แล้วแสดงช่องตัวเลข (1–240) พร้อมหน่วย "fps"
- เปลี่ยน Graphics card แล้วแสดง Inline callout `info`: "Takes effect after the engine restarts." [Restart now]
- ด้านบนของหมวดนี้มี **Resource meter** แสดงการใช้งานจริงของ Lumora (Engine / UI / GPU) พร้อมกราฟ sparkline 60 วินาที ซึ่งวาดด้วย SVG path เดียว และอัปเดตเฉพาะตอนเปิดหน้านี้

### 16.6 Auto-pause

หัวข้อหมวด: **"Save power when you can't see the wallpaper"**

| ชื่อ | ไอคอน | ค่าเริ่มต้น |
|---|---|---|
| An app is fullscreen | `maximize` | **On** |
| A game is running | `gamepad-2` | **On** |
| The desktop is fully covered | `app-window` | **On** |
| The screen is locked | `lock` | **On** |
| The PC is asleep | `moon` | เปิดเสมอ (แสดงเป็นข้อความ ไม่มี Toggle) |
| On battery | `battery-low` | Select: Keep playing / Limit to 15, 24 หรือ 30 fps / Show still image — ค่าเริ่มต้น **Limit to 30 fps** |
| Battery saver is on | `leaf` | **Show still image** |

- ลิงก์ **"App exceptions…"** เปิด Dialog เพิ่มแอปที่ "Never pause for" หรือ "Always pause for"

### 16.7 Desktop

| ชื่อ | ตัวควบคุม |
|---|---|
| Your original Windows wallpaper | ภาพย่อ 160×90 + ชื่อไฟล์ + [Restore now] |
| Restore it when Lumora quits | Toggle (On) |
| Let wallpapers react to the mouse | Toggle (On) |
| Show desktop icons on top | ข้อความยืนยันสถานะ (อ่านอย่างเดียว) |

### 16.8 Advanced

| ชื่อ | ตัวควบคุม |
|---|---|
| Background engine | จุดสถานะ + "Running · v0.2.0 · PID 18244" (`mono` caption) · [Restart] · [Stop…] (Danger) |
| Diagnostics | [Open log folder] · [Export diagnostics (.zip)] |
| Allow web wallpapers to use the internet | Toggle (Off) |
| Unlimited frame rate | Toggle (Off) + คำเตือน `warning` |
| Clear thumbnail cache | ปุ่ม + แสดงขนาดปัจจุบัน เช่น "84 MB" |
| Reset all settings | [Reset…] → Dialog |

### 16.9 About

```
◆ Lumora                       (โลโก้ 56px gradient)
Version 0.2.0 · Stable channel  [Beta ▾]
[Check for updates]   ✓ You're up to date
[●] Install updates automatically

Website · GitHub · Report a problem · Privacy
Open-source licenses ›   (รวม LGPL ของ ffmpeg/libmpv)
```

---

## 17. Tray, Onboarding, Dialog, Toast และ Empty state

### 17.1 Tray menu

```
◆ Lumora · Playing on 2 displays
─────────────────────────────
⏸  Pause                Ctrl+Alt+P
⏭  Next wallpaper       Ctrl+Alt+→
🔇 Mute
─────────────────────────────
▭  Display 1         ▸  (5 รายการล่าสุด)
▭  Display 2         ▸
─────────────────────────────
Open Lumora
Settings
─────────────────────────────
Quit
```

- ใช้เมนู native ของระบบ (ไม่ใช่ WebView) จึงไม่กินแรมเพิ่ม
- คลิกซ้ายที่ไอคอนเพื่อเปิดหน้าต่าง (สร้าง WebView ใหม่)

### 17.2 Onboarding (4 ขั้น)

| ขั้น | หัวข้อ (`display`) | เนื้อหา |
|---|---|---|
| 1 | Live wallpapers that stay out of your way | ภาพ Hero ที่มี brand-gradient แบบนิ่ง + [Get started] |
| 2 | Where should we keep your wallpapers? | เลือกโฟลเดอร์ + Drop zone เล็ก |
| 3 | Keep your PC fast | Toggle 3 ตัว: Start with Windows · Pause for fullscreen & games · Battery saving |
| 4 | You're all set | "Closing the window keeps Lumora running in the tray." + [Open library] |

- ตัวบอกขั้นเป็นจุด 4 จุดด้านล่าง (ขั้นปัจจุบันเป็นแถบยาว 24px สีเน้น)
- ทุกขั้นมี [Skip] แบบ Ghost ที่มุมขวาบน

### 17.3 Dialog

| ส่วน | สเปก |
|---|---|
| ขนาด | กว้าง 440px · radius 14px · padding 24px · ชั้น 3 + เงา |
| Backdrop | ดำ 50% (**ไม่ใช้ blur**) |
| หัวข้อ | `title` 20/600 |
| เนื้อหา | `body` สี `neutral-800` |
| ปุ่ม | ชิดขวา: [Cancel] (Secondary) [Stop] (Danger solid) |
| การกด Esc | ปิด Dialog และโฟกัสกลับไปที่ปุ่มที่เปิด |

### 17.4 Toast

- มุมขวาล่าง เหนือ Now playing bar 16px · กว้าง 360px · แสดงพร้อมกันได้ไม่เกิน 3 อัน
- ไอคอนสถานะ + ข้อความ + ปุ่ม Action 1 ปุ่ม (เช่น Undo)
- หายเองใน 6 วินาที (Error ไม่หายเอง) · หยุดนับเวลาเมื่อเอาเมาส์ชี้

### 17.5 รูปแบบข้อความผิดพลาด

**เกิดอะไรขึ้น → ทำไม → ทำอย่างไรต่อ**

| สถานการณ์ | ข้อความ | ปุ่ม |
|---|---|---|
| ไม่มี codec | Can't play this WebM. Your PC needs the VP9 extension. | [Get extension] |
| Engine ล่ม | The engine stopped unexpectedly. Your wallpaper has been restored. | [Restart] [View log] |
| ไฟล์หาย | This file was moved or deleted. | [Locate] [Remove] |
| GPU ไม่รองรับ | Your graphics driver is too old for DX12. Lumora is using compatibility mode. | [Learn more] |

---

## 18. การออกแบบให้ใช้ทรัพยากรน้อยที่สุด

### 18.1 งบประมาณทรัพยากร (Performance budget)

| สถานการณ์ | CPU | GPU | RAM (Engine) | RAM (UI) |
|---|---|---|---|---|
| ภาพนิ่ง | ~0% | 0% (วาดครั้งเดียว) | ≤40 MB | — (ปิดหน้าต่างแล้ว) |
| วิดีโอ 1080p 30fps | ≤1% | ≤3% | ≤70 MB | — |
| วิดีโอ 4K 60fps | ≤2% | ≤8% | ≤120 MB | — |
| หยุดชั่วคราว | 0% | 0% | ≤30 MB (หลังคืนหน่วยความจำ) | — |
| เปิดหน้าต่าง Library | ≤2% ตอนไม่มีการใช้งาน | ≤1% | — | ≤120 MB |
| Disk I/O ตอนไม่มีการใช้งาน | 0 | — | — | — |
| Wake-ups ตอนไม่มีการใช้งาน | ≤1 ครั้งต่อวินาที | — | — | — |

> ทุก Pull Request ต้องผ่าน Benchmark อัตโนมัติ ถ้าค่าเกินงบ 10% ให้ CI แจ้งเตือน

### 18.2 ฝั่ง Engine (lumora-daemon)

| เทคนิค | รายละเอียด | ช่วยประหยัด |
|---|---|---|
| **วาดเฉพาะเมื่อมีเฟรมใหม่** | ภาพนิ่งวาดครั้งเดียวแล้วหยุด ส่วนวิดีโอวาดตาม fps ของไฟล์ ไม่ใช่ fps ของจอ | GPU, CPU |
| **Zero-copy** | ส่งเฟรมจาก Media Foundation (D3D11) ไป wgpu (DX12) ผ่าน Shared NT Handle | CPU, RAM, แบนด์วิดท์หน่วยความจำ |
| **ถอดรหัสที่ความละเอียดจอ** | ถ้าไฟล์ 4K แต่จอ 1080p ให้ MF ย่อขนาดตอนถอดรหัสด้วย Video Processor | GPU, VRAM |
| **ใช้ไฟล์ร่วมกันข้ามจอ** | วิดีโอเดียวกันบนหลายจอใช้ตัวถอดรหัสตัวเดียว | CPU, GPU, RAM |
| **หยุดเมื่อมองไม่เห็น** | ตรวจด้วย event (`SetWinEventHook`, `WTS_SESSION_LOCK`, `WM_POWERBROADCAST`) แทนการวนเช็ก | CPU |
| **Efficiency mode (EcoQoS)** | `SetProcessInformation(ProcessPowerThrottling)` + ลำดับความสำคัญของเธรด Below normal | CPU, แบตเตอรี่ |
| **I/O priority ต่ำ** | อ่านไฟล์ด้วย `FILE_FLAG_SEQUENTIAL_SCAN` และ background I/O | ดิสก์ |
| **คืนหน่วยความจำเมื่อหยุดนาน** | หยุดเกิน 60 วินาที: ปล่อย decoder และ texture ที่ไม่ใช้ แล้วเรียก `EmptyWorkingSet` · เก็บเฟรมสุดท้ายไว้ 1 เฟรม | RAM, VRAM |
| **ตัวจับเวลารวมกลุ่ม** | ใช้ `SetWaitableTimerEx` ที่มีค่า tolerance ให้ Windows รวม wake-up เข้าด้วยกัน | CPU, แบตเตอรี่ |
| **ไม่มี busy loop** | ทุกเธรดรอด้วย event หรือ channel เท่านั้น | CPU |
| **GIF** | อัปโหลดเฟรมขึ้น GPU ครั้งเดียว ถ้าไฟล์ใหญ่กว่า 50 MB หรือเกิน 300 เฟรม ให้แปลงเป็นวิดีโอ | RAM |
| **FFT** | เปิด audio loopback เฉพาะเมื่อ scene ใช้และผู้ใช้เปิดตัวเลือกนี้ | CPU |
| **Present mode** | ใช้ `Fifo` (VSync) ไม่ใช้ `Immediate` | GPU, ความร้อน |
| **ภาพย่อ** | สร้างครั้งเดียวด้วย GPU · WebP 480px · จำกัดแคช 200 MB (LRU) | ดิสก์, CPU |
| **Log** | ระดับ Info ขึ้นไป · หมุนไฟล์ที่ 5 MB · เก็บ 3 ไฟล์ | ดิสก์ |

### 18.3 ฝั่ง UI (Tauri + React)

| เทคนิค | รายละเอียด |
|---|---|
| **ปิด WebView จริงเมื่อปิดหน้าต่าง** | ดัก `ExitRequested` + `prevent_exit()` · สร้างใหม่ตอนเปิดจากถาด · เป้าหมาย: แรม UI กลับเป็น 0 |
| **ไม่ใช้ backdrop-filter** | ใช้ Mica ของระบบแทน blur ด้วย CSS ซึ่งกิน GPU ทุกเฟรม |
| **ไม่มีแอนิเมชันวน** | ไม่มี shimmer, glow ที่เต้น หรือ gradient ที่ขยับ |
| **แอนิเมชันเฉพาะ transform/opacity** | ตามข้อ 10.2 |
| **Virtualized list** | TanStack Virtual · เรนเดอร์เฉพาะการ์ดที่มองเห็น + overscan 1 แถว |
| **ภาพย่อ** | `loading="lazy"` + `decoding="async"` + ขนาดคงที่ เพื่อไม่ให้ layout ขยับ |
| **วิดีโอพรีวิว** | ใช้ WebP แบบเคลื่อนไหว ไม่ใช้แท็ก `<video>` · เล่นได้ครั้งละการ์ดเดียว |
| **Event-driven** | ข้อมูลมาจาก daemon ผ่าน IPC event · ไม่มี polling ยกเว้น Resource chip (2 วินาที) ซึ่งหยุดเมื่อ `document.hidden` |
| **State management** | Zustand + selector เพื่อให้รีเรนเดอร์เฉพาะคอมโพเนนต์ที่เกี่ยวข้อง · ใช้ `React.memo` กับการ์ด |
| **Code splitting** | `React.lazy` แยกแต่ละหน้า · โหลด Settings และ Playlists เมื่อเปิดหน้านั้นเท่านั้น |
| **ขนาดไฟล์ JS** | ≤250 KB gzip สำหรับหน้าแรก · ห้ามใช้ไลบรารี UI ขนาดใหญ่ (MUI, Ant Design) · ใช้ Radix Primitives เฉพาะที่จำเป็น |
| **ฟอนต์** | ใช้ฟอนต์ระบบ · ไฟล์ที่บันทึกในแอปเป็น WOFF2 subset ≤150 KB รวม |
| **ไอคอน** | Lucide แบบ import ทีละตัว · ไม่ใช้ icon font |
| **CSS** | ใช้ CSS variables + CSS Modules หรือ Tailwind ที่ purge แล้ว · ≤30 KB gzip |
| **Debounce** | ค้นหา 150ms · Slider ส่งค่าไป daemon ทุก 50ms (throttle) และส่งค่าสุดท้ายเมื่อปล่อยเมาส์ |

### 18.4 ฝั่ง Web wallpaper (wry)

- จำกัด fps ของหน้าเว็บด้วย shim ที่ครอบ `requestAnimationFrame`
- หยุดหน้าเว็บด้วย `TrySuspendAsync` ของ WebView2 เมื่อ Auto-pause ทำงาน
- จำกัดจำนวน Web wallpaper ที่เปิดพร้อมกัน (หลายจอใช้ WebView ตัวเดียวถ้าเป็นวอลเปเปอร์เดียวกัน)
- ตั้ง `MemoryUsageTargetLevel = Low` เมื่อหยุด
- ใช้ CSP เข้มงวดและปิดอินเทอร์เน็ตเป็นค่าเริ่มต้น

### 18.5 การวัดผล

| เครื่องมือ | วัดอะไร |
|---|---|
| Windows Performance Recorder / Analyzer | CPU, wake-ups และ GPU queue |
| PresentMon | fps และ frame time ของ daemon |
| Task Manager › Details (Private working set) | แรมจริง |
| `powercfg /srumutil` | การใช้พลังงานระยะยาว |
| Chrome DevTools (Performance, Rendering › Paint flashing) | การรีเพนต์ของ UI |
| ทดสอบ Soak test 72 ชั่วโมง | หน่วยความจำรั่ว |

---

## 19. Accessibility และภาษา

- ทุกฟังก์ชันใช้คีย์บอร์ดได้ · Focus ring 2px สีเน้น ระยะห่าง 2px (`:focus-visible`)
- ปุ่มไอคอนมี `aria-label` · Toggle มี `role="switch"` · Slider มี `aria-valuetext`
- Live region (`aria-live="polite"`) สำหรับการเปลี่ยนสถานะ เช่น "Wallpaper paused because a game is running"
- รองรับ Text scaling 200% และ High contrast (`forced-colors: active`)
- ทุกข้อความอยู่ใน `locales/en.json` และ `locales/th.json` (i18next)
- ข้อความภาษาไทยยาวกว่าภาษาอังกฤษราว 20–30% ทุกปุ่มและ chip ต้องยืดความกว้างได้ ไม่ตั้งความกว้างตายตัว
- วันที่และตัวเลขใช้ `Intl.DateTimeFormat` / `Intl.NumberFormat` ตามภาษา

### 19.1 Copywriting (ก่อน → หลัง)

| เดิม | ใหม่ (EN) | ใหม่ (TH) |
|---|---|---|
| Compositor studio | Live wallpaper | วอลเปเปอร์เคลื่อนไหว |
| Engine ready · 1 active display output | Running · 1 display | กำลังทำงาน · 1 จอ |
| Compositor daemon process | Background engine | ตัวทำงานเบื้องหลัง |
| iris-daemon is active… holds GPU surfaces | Keeps your wallpaper running when this window is closed. | วอลเปเปอร์ยังเล่นต่อแม้ปิดหน้าต่างนี้ |
| Render scale: the window covers the screen… | Lower uses less GPU. The picture may look softer. | ยิ่งต่ำยิ่งประหยัดการ์ดจอ แต่ภาพอาจนุ่มลง |
| Frame rate cap (1-1000 or empty for uncapped) | Frame rate limit | จำกัดเฟรมเรต |
| Hold the last frame on battery | On battery: Show still image | เมื่อใช้แบต: แสดงภาพนิ่ง |
| Detect default / Save path | Reset to default (บันทึกอัตโนมัติ) | คืนค่าเริ่มต้น |
| `\\.\DISPLAY1` | Display 1 · 2560×1440 · 144 Hz | จอ 1 · 2560×1440 · 144 Hz |
| CPU 64% / RAM 97% | Lumora 48 MB · GPU 2% | Lumora 48 MB · GPU 2% |

---

## 20. Design Tokens (CSS)

```css
:root {
  /* Brand */
  --brand-violet: #7C6CF2;
  --brand-blue:   #4C8DF6;
  --brand-teal:   #2BC4B0;
  --brand-gradient: linear-gradient(135deg, var(--brand-violet) 0%, var(--brand-blue) 55%, var(--brand-teal) 100%);

  /* Accent (ถูกแทนที่ด้วยสีเน้นของ Windows ตอนเริ่มโปรแกรม) */
  --accent: var(--brand-violet);
  --on-accent: #FFFFFF;
  --accent-subtle: color-mix(in oklch, var(--accent) 14%, transparent);

  /* Typography */
  --font-ui: "Segoe UI Variable Text", "Segoe UI", "Inter Variable", "Noto Sans Thai", "Leelawadee UI", system-ui, sans-serif;
  --font-display: "Segoe UI Variable Display", "Inter Variable", "Noto Sans Thai", system-ui, sans-serif;
  --font-mono: "Cascadia Mono", "JetBrains Mono", ui-monospace, monospace;
  --fs-display: 32px; --fs-title-lg: 24px; --fs-title: 20px; --fs-section: 16px;
  --fs-body: 14px; --fs-caption: 12px; --fs-overline: 11px; --fs-mono: 12.5px;
  --fw-regular: 400; --fw-strong: 600; --fw-display: 650;
  --lh-body: 1.5;

  /* Spacing */
  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px;
  --space-5: 20px; --space-6: 24px; --space-8: 32px; --space-12: 48px;

  /* Radius */
  --radius-xs: 4px; --radius-sm: 6px; --radius-md: 10px; --radius-lg: 14px; --radius-full: 999px;

  /* Motion */
  --dur-fast: 100ms; --dur-base: 150ms; --dur-slow: 220ms; --dur-ambient: 400ms;
  --ease-out: cubic-bezier(0.2, 0, 0, 1);
  --ease-in: cubic-bezier(0.4, 0, 1, 1);

  /* Elevation */
  --shadow-overlay: 0 12px 32px -8px rgb(0 0 0 / 0.5);

  /* Layout */
  --sidebar-w: 240px; --sidebar-w-collapsed: 64px;
  --topbar-h: 56px; --titlebar-h: 32px; --nowplaying-h: 64px; --detail-w: 360px;
}

:root[data-theme="dark"] {
  --neutral-0:#07080B; --neutral-50:#0C0E13; --neutral-100:#11141A; --neutral-150:#161A22;
  --neutral-200:#1C212B; --neutral-300:#262C38; --neutral-400:#363D4B; --neutral-500:#5B6375;
  --neutral-600:#8B94A7; --neutral-700:#B5BCCA; --neutral-800:#DDE1E9; --neutral-900:#F3F5F8;
  --success:#3FB950; --warning:#E8A33D; --danger:#F2555A; --info:#4C9EF5;
}

:root[data-theme="light"] {
  --neutral-0:#FFFFFF; --neutral-50:#F6F7F9; --neutral-100:#EFF1F5; --neutral-150:#FFFFFF;
  --neutral-200:#F2F4F7; --neutral-300:#DCE0E7; --neutral-400:#C4CAD5; --neutral-500:#9AA2B1;
  --neutral-600:#5C6474; --neutral-700:#3D4452; --neutral-800:#1F242E; --neutral-900:#11141A;
  --success:#1A7F37; --warning:#9A6700; --danger:#CF222E; --info:#0969DA;
  --shadow-overlay: 0 12px 32px -8px rgb(15 20 30 / 0.18);
}

:lang(th) { --lh-body: 1.65; }

body {
  font: var(--fw-regular) var(--fs-body)/var(--lh-body) var(--font-ui);
  color: var(--neutral-900);
  background: var(--neutral-50);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

.num { font-variant-numeric: tabular-nums; }

:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0ms !important; transition-duration: 0ms !important; }
}

/* ตัวอย่างปุ่ม Primary */
.btn-primary {
  height: 34px; padding: 0 14px; gap: 8px;
  border-radius: var(--radius-sm);
  background: var(--accent); color: var(--on-accent);
  font-weight: var(--fw-strong);
  transition: background-color var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}
.btn-primary:hover  { background: oklch(from var(--accent) calc(l + 0.04) c h); }
.btn-primary:active { background: oklch(from var(--accent) calc(l - 0.04) c h); transform: scale(0.98); }
.btn-primary:disabled { opacity: 0.4; cursor: not-allowed; }
```

---

## 21. Checklist ก่อนปล่อยเวอร์ชัน

### ดีไซน์
- [ ] ทุกหน้ามีปุ่ม Primary ไม่เกิน 1 ปุ่ม
- [ ] ไม่มีปุ่มที่ไม่มีข้อความหรือไอคอน
- [ ] ไม่มีค่า HEX ในคอมโพเนนต์ (ใช้ token ทั้งหมด)
- [ ] ไม่มีตัวเอียงในข้อความภาษาไทย
- [ ] ตัวเลขที่เปลี่ยนค่าใช้ tabular-nums
- [ ] สถานะทุกอย่างมีทั้งสี ไอคอน และข้อความ
- [ ] ผ่าน Light / Dark / High contrast

### ประสิทธิภาพ
- [ ] ภาพนิ่ง: GPU 0% หลังวาดเสร็จ
- [ ] Auto-pause: CPU และ GPU 0% เมื่อหยุด
- [ ] ปิดหน้าต่างแล้วไม่มีโปรเซส WebView ค้าง
- [ ] ไม่มี CSS animation ที่วนไม่รู้จบตอนไม่มีการโหลด
- [ ] ไม่มี `backdrop-filter`
- [ ] JS หน้าแรก ≤250 KB gzip
- [ ] Soak test 72 ชั่วโมงแล้วแรมไม่เพิ่มเกิน 5%

### Accessibility และภาษา
- [ ] ใช้งานด้วยคีย์บอร์ดได้ครบทุกหน้า
- [ ] คอนทราสต์ผ่าน WCAG AA
- [ ] Text scaling 200% ไม่ล้น
- [ ] คำแปลภาษาไทยครบ 100%