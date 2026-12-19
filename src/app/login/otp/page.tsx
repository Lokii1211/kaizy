import { redirect } from "next/navigation";

// OTP login was replaced by email + password. Old links land on /login.
export default function OtpLoginRemovedPage() {
  redirect("/login");
}
