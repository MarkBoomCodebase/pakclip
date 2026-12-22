import { redirect } from "next/navigation";

/**
 * Per Master Spec Section 03:
 * "หลังเข้าแอปให้เปิดหน้าค้นหาสินค้าทันที"
 */
export default function HomePage() {
  redirect("/tiktok_shop/products");
}
