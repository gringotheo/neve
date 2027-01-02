import type { ComponentProps, ReactNode } from "react";
import { useIsDesktop } from "../hooks/useIsDesktop";
import { BottomSheet } from "./BottomSheet";

type Props = Omit<ComponentProps<typeof BottomSheet>, "plain"> & {
  /** Wide layout: the class of the box around the content; none adds no box. */
  wideClass?: string;
  /** Outside the sheet's scrolling content. */
  heading?: ReactNode;
};

/**
 * A map tab's content: a sheet over the map on a phone, part of the panel on the wide layout.
 * One tree for both, so turning a phone keeps what was typed, opened and focused.
 */
export function MapPanel({ wideClass, heading, children, ...sheet }: Props) {
  const wide = useIsDesktop();
  return (
    <div className={wide ? wideClass : "map-screen"} style={wide && !wideClass ? { display: "contents" } : undefined}>
      {heading}
      <BottomSheet plain={wide} {...sheet}>
        {children}
      </BottomSheet>
    </div>
  );
}
