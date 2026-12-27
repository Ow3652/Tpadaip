# AIP Airports (Tpadaip)

หน้าแอปสรุปข้อมูลสนามบินจาก AIP Thailand (AD 2) รายสนาม สำหรับ iPad ใช้ออฟไลน์ได้

- ข้อมูลมาจาก Google Sheet "AIP Airports" + Apps Script (ดึงจาก eAIP ของ กพท. ตามรอบ AIRAC 28 วัน)
- repo นี้มีเฉพาะโค้ดหน้าแอป **ไม่มีข้อมูลหรือ PDF ของ AIP** — ข้อมูลและ chart ถูกเก็บใน iPad แต่ละเครื่องเท่านั้น
- ไม่รวม SID / STAR และ helipad

## ไฟล์
| ไฟล์ | หน้าที่ |
|---|---|
| `index.html` | หน้าแอปทั้งหมด |
| `sw.js` | เก็บตัวแอปไว้ในเครื่อง เปิดได้ตอนไม่มีเน็ต (เปลี่ยน `CACHE` ทุกครั้งที่แก้แอป) |
| `manifest.webmanifest`, `icon-*.png` | สำหรับ Add to Home Screen |
| `lib/pdf.min.js`, `lib/pdf.worker.min.js` | pdf.js 3.11.174 สำหรับเปิด chart |

## ใช้งานบน iPad
1. เปิดลิงก์ GitHub Pages ใน Safari → ปุ่ม Share → **Add to Home Screen**
2. เปิดแอปจากหน้าจอโฮม → ⚙︎ → วางที่อยู่ Web app (ลงท้าย `/exec`) → อัปเดตข้อมูลสนามบิน
3. กด **ดาวน์โหลด chart ทั้งหมดเก็บในเครื่อง** ก่อนบิน (ทำใหม่ทุกครั้งที่มีรอบ AIRAC ใหม่)

## เวอร์ชัน
- v1.0.1 (27 DEC 2026) — ซ่อนป้ายว่างตอนยังไม่มีข้อมูล
- v1.0.0 (27 DEC 2026) — นำร่อง VTBD, VTCC, VTUD + VTBH (นอก AIP)
