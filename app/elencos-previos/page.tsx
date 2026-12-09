import { redirect } from "next/navigation";

/** Elencos Prévios agora vive no ambiente LAB. */
export default function Redirect() {
  redirect("/lab/elencos-previos");
}
