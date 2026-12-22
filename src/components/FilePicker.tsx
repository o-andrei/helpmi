import { type ReactNode, useState } from "react";

type Props = { label: string; accept: string[]; multiple?: boolean; disabled?: boolean; onFiles: (files: File[]) => void; children: ReactNode };

/** A dashed area to drop files on, or click to choose them. */
export function DropZone({ label, accept, multiple, disabled, onFiles, children }: Props) {
  const [over, setOver] = useState(false);
  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const files = [...e.dataTransfer.files];
        if (files.length && !disabled) onFiles(multiple ? files : files.slice(0, 1));
      }}
      className={`relative flex cursor-pointer flex-col items-center gap-3 rounded-[10px] border-[1.5px] border-dashed border-drop-line px-4 py-6 text-center text-[15px] font-medium focus-within:outline-2 focus-within:outline-accent ${over ? "bg-accent-soft" : "bg-canvas"}`}
    >
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-accent">
        <path d="M12 16V4M6.5 9.5L12 4l5.5 5.5M3.5 20.5h17" />
      </svg>
      {children}
      <FileInput label={label} accept={accept} multiple={multiple} disabled={disabled} onFiles={onFiles} />
    </label>
  );
}

export function FileInput({ label, accept, multiple, disabled, onFiles }: Omit<Props, "children">) {
  return (
    <input
      type="file"
      aria-label={label}
      accept={accept.join(",")}
      multiple={multiple}
      disabled={disabled}
      className="sr-only"
      onChange={(e) => {
        const files = [...(e.target.files ?? [])];
        // Lets the same file be chosen again.
        e.target.value = "";
        if (files.length) onFiles(files);
      }}
    />
  );
}
