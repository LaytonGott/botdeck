import { appIconUrl, useAppIcon } from "~/bots/branding/appIcon";

export function T3AppIcon(props: { readonly className?: string }) {
  const [color] = useAppIcon();
  return <img src={appIconUrl(color)} alt="" className={props.className} />;
}
