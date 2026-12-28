import { redirect } from "next/navigation";

/** Students have no sign-in of their own: old links go to the ID card page. Attendance needs only the QR code. */
export default function StudentPage() {
  redirect("/id-photo");
}
