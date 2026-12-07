import { cn } from "cn";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { AccountUser } from "../../shared/contracts";

export default function AccountAvatar({
  user,
  className,
}: {
  user: AccountUser;
  className?: string;
}) {
  const initial = Array.from(user.displayName.trim() || user.username)[0];
  return (
    <Avatar className={cn("avatar", className)} aria-hidden="true">
      {user.avatar && <AvatarImage src={user.avatar} alt="" />}
      <AvatarFallback>{initial}</AvatarFallback>
    </Avatar>
  );
}
