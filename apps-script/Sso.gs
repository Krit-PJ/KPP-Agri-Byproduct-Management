/**
 * ABM 1.9.0 (2 ธ.ค. 2569) — แยกการเข้าสู่ระบบออกจากตัวตนกลาง (Agri-Risk Map)
 *
 * เดิม (1.0.0–1.8.x) เจ้าหน้าที่เข้าสู่ระบบผ่านตัวตนกลางที่ใช้ร่วมกับ Agri-Risk Map และ Smart Agri
 * ผู้ใช้ตัดสินใจ (2 ธ.ค. 2569) ให้แยก เพราะเข้าช้าและใช้บนมือถือยาก:
 *   - เจ้าหน้าที่ (Admin): ลงทะเบียนและเข้าสู่ระบบด้วยหมายเลขโทรศัพท์ที่ ABM โดยตรง (เรียก API ครั้งเดียว)
 *     ยังต้องรอ Mini Super Admin / Super Admin อนุมัติ · กรอกผิดเกินกำหนดถูกล็อก 15 นาที · จดจำเครื่อง 30 วัน
 *   - Mini Super Admin / Super Admin: ชื่อผู้ใช้ + รหัสผ่านเหมือนเดิม
 *   - ไม่เรียก Agri-Risk อีก (ไม่มี id_redeem / id_register) · Script Properties SSO_MODE, SSO_IDP_URL,
 *     SSO_PROVINCE_CODE ไม่ถูกใช้แล้ว ลบทิ้งได้
 *
 * ไฟล์นี้คงชื่อเดิมไว้ (แทนที่เนื้อหาในโปรเจกต์ Apps Script) เพื่อไม่ให้มีฟังก์ชันเก่าค้างอยู่
 * เหลือเฉพาะการกันเกษตรกร/ผู้รับซื้อของ Green Gain Hub ไม่ให้สมัครเป็นเจ้าหน้าที่ (จาก feed marketPhones)
 */
const MARKET_ACCOUNT_MSG = 'MARKET_ACCOUNT: หมายเลขนี้ลงทะเบียนเป็นเกษตรกรหรือผู้รับซื้อ ใช้ได้เฉพาะ Green Gain Hub (ระบบนี้สำหรับเจ้าหน้าที่)';

/** หมายเลขนี้เป็นผู้ใช้ Green Gain Hub (เกษตรกร/ผู้รับซื้อ) หรือไม่ — ตรวจจาก SHA-256 ใน feed */
function staffIsMarketPhone_(phone) {
  return gghIsMarketPhone_(phone);
}
