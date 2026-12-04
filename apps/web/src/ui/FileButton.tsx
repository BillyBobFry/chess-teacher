import type { ReactNode } from "react";
import { FileTrigger } from "react-aria-components";
import { Button } from "./Button.tsx";

/** A secondary button that opens the device's file picker; the file chosen is read by the caller. */
export function FileButton({
  acceptedFileTypes,
  onSelect,
  children,
  className,
}: {
  /** Extensions (".pgn") and MIME types the picker offers. */
  acceptedFileTypes: string[];
  onSelect: (file: File) => void;
  children: ReactNode;
  /** Placement only. */
  className?: string;
}) {
  return (
    <FileTrigger
      acceptedFileTypes={acceptedFileTypes}
      onSelect={(files) => {
        const file = files?.[0];
        if (file) onSelect(file);
      }}
    >
      <Button className={className}>{children}</Button>
    </FileTrigger>
  );
}
