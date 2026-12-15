type Props = {
  user: {
    discordName: string;
    discordUsername?: string | null;
  };
  className?: string;
  /**
   * Puts the name itself in the hover text too, ahead of the @username, for a
   * name that a narrow table may cut short. Its own title takes precedence
   * over one on a parent, so the parent cannot say this instead.
   */
  nameInTitle?: boolean;
};

/**
 * A member's name as the Discord server shows it. Nicknames change often, so
 * hovering shows their @username, which changes far less.
 */
export default function MemberName({
  user,
  className,
  nameInTitle = false,
}: Props) {
  const handle = user.discordUsername;
  const username =
    handle && handle !== user.discordName ? `@${handle}` : undefined;
  const title = nameInTitle
    ? username
      ? `${user.discordName} (${username})`
      : user.discordName
    : username;

  return (
    <span title={title} className={className}>
      {user.discordName}
    </span>
  );
}
