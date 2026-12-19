import { useRef, useState } from "react";
import { useGT } from "gt-react";
import { XIcon } from "lucide-react";
import { Button } from "../components/ui/button";
import { toastManager } from "../components/ui/toast";
import { cn } from "../lib/utils";

export function BotAvatar({ avatar, large }: { avatar: string; large?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full leading-none",
        large ? "size-10 bg-muted text-2xl" : "size-4.5 text-base",
      )}
    >
      {avatar.startsWith("data:image/png;base64,") ? (
        <img src={avatar} alt="" className="size-full object-cover" />
      ) : (
        avatar
      )}
    </span>
  );
}

async function readAvatar(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const size = Math.min(bitmap.width, bitmap.height);
    canvas
      .getContext("2d")!
      .drawImage(
        bitmap,
        (bitmap.width - size) / 2,
        (bitmap.height - size) / 2,
        size,
        size,
        0,
        0,
        96,
        96,
      );
    return canvas.toDataURL("image/png");
  } finally {
    bitmap.close();
  }
}

export function AvatarPicker({
  name,
  avatar,
  onChange,
}: {
  name: string;
  avatar: string;
  onChange: (avatar: string | null) => void;
}) {
  const gt = useGT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const change = async (file: File) => {
    setBusy(true);
    try {
      onChange(await readAvatar(file));
    } catch {
      toastManager.add({
        type: "error",
        title: gt`Could not read the image. Choose another file.`,
      });
    }
    setBusy(false);
  };
  return (
    <div className="relative shrink-0">
      <input
        type="file"
        ref={input}
        hidden
        accept="image/png,image/jpeg,image/webp"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void change(file);
        }}
      />
      <Button
        size="icon-lg"
        variant="ghost"
        disabled={busy}
        aria-label={gt`Change ${{ name }} avatar`}
        onClick={() => input.current?.click()}
      >
        <BotAvatar avatar={avatar} large />
      </Button>
      {avatar.startsWith("data:") ? (
        <div className="absolute -end-1 -top-1">
          <Button
            size="icon-tiny"
            variant="outline"
            disabled={busy}
            aria-label={gt`Reset ${{ name }} avatar`}
            onClick={() => onChange(null)}
          >
            <XIcon className="size-3" />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
