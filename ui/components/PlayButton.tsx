import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import type { Target } from "../../shared/types";
import { watchPath } from "../../shared/protocol";
import { useRemote } from "../remote/RemoteContext";
import { DEFAULT_PLAYER } from "../player/adapters";
import { usePreferredPlayer } from "../player/preferred";

/**
 * Starts a title or episode. On the TV it's a link to the player; on the phone a button that plays it on the phone, or on the
 * picked TV (designs: Phone · Watch and cast). `hero`: the big button, which says "on Living room" while casting.
 */
export function PlayButton({
  target,
  hero,
  children,
  ...props
}: {
  target: Target;
  hero?: boolean;
  children: ReactNode;
  className?: string;
  autoFocus?: boolean;
  "data-episode"?: number;
  "aria-current"?: boolean;
  "aria-keyshortcuts"?: string;
  onKeyDown?: React.KeyboardEventHandler;
}) {
  const remote = useRemote();
  const player = usePreferredPlayer(); // starts in the player chosen on the title page
  const { pathname } = useLocation();
  if (!remote)
    return (
      // `from`: the player's Back returns to this entry instead of stacking a new one (see Player).
      <Link to={watchPath(target) + (player === DEFAULT_PLAYER ? "" : `?player=${player}`)} state={{ from: pathname }} {...props}>
        {children}
      </Link>
    );
  const { autoFocus: _, ...rest } = props; // the TV's focus-the-primary-action rule doesn't apply on a touch screen
  return (
    <button type="button" onClick={() => remote.play(target)} {...rest}>
      {children}
      {hero && remote.castTo && ` on ${remote.castTo.name}`}
    </button>
  );
}
