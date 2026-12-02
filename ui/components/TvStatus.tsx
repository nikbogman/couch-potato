import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { fetchMe } from "../lib/account";

/** Phone: the account's initial in a pill; opens Settings. */
export function AccountLink() {
  const me = useQuery({ queryKey: ["me"], queryFn: fetchMe });
  return (
    <Link
      to="/remote/settings"
      aria-label={me.data ? `Settings, signed in as ${me.data.name}` : "Settings"}
      style={{ display: "grid", placeItems: "center", width: 44, height: 44, borderRadius: 999, background: "var(--accent)", color: "var(--ink)", fontWeight: 700, textDecoration: "none", flex: "none" }}
    >
      {me.data?.name[0]?.toUpperCase()}
    </Link>
  );
}
