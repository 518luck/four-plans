import type { AccountUser } from "../../shared/contracts";

export default function AccountAvatar({
  user,
  className = "",
}: {
  user: AccountUser;
  className?: string;
}) {
  const classes = `avatar ${className}`.trim();
  if (user.avatar) {
    return (
      <img
        className={classes}
        src={user.avatar}
        alt=""
        style={{ objectFit: "cover" }}
      />
    );
  }
  const initial = Array.from(user.displayName.trim() || user.username)[0];
  return (
    <span className={classes} aria-hidden="true">
      {initial}
    </span>
  );
}
