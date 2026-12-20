import { useRef, useState } from "react";
import { T, useGT } from "gt-react";
import { ImagePlusIcon, XIcon } from "lucide-react";
import { Button } from "../components/ui/button";
import { toastManager } from "../components/ui/toast";
import { cn } from "../lib/utils";
import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import otter from "./avatars/otter.webp";
import raccoon from "./avatars/raccoon.webp";
import cat from "./avatars/cat.webp";
import fox from "./avatars/fox.webp";
import dog from "./avatars/dog.webp";
import owl from "./avatars/owl.webp";

const portraits = new Map([
  ["Otter", otter],
  ["Raccoon", raccoon],
  ["Cat", cat],
  ["Fox", fox],
  ["Dog", dog],
  ["Owl", owl],
]);

export function BotAvatar({ avatar, large }: { avatar: string; large?: boolean }) {
  const src = avatar.startsWith("data:image/png;base64,") ? avatar : portraits.get(avatar);
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full leading-none",
        large ? "size-10 bg-muted text-2xl" : "size-4.5 text-base",
      )}
    >
      {src ? <img src={src} alt="" className="size-full object-cover" /> : avatar}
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
  defaultAvatar,
  onChange,
}: {
  name: string;
  avatar: string;
  defaultAvatar: string;
  onChange: (avatar: string | null) => void;
}) {
  const gt = useGT();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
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
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={<Button size="icon-lg" variant="ghost" type="button" />}
          disabled={busy}
          aria-label={gt`Change ${{ name }} avatar`}
        >
          <BotAvatar avatar={avatar} large />
        </PopoverTrigger>
        <PopoverPopup padding="compact" align="start" aria-label={gt`Change ${{ name }} avatar`}>
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-3 gap-2 py-1">
              {Array.from(portraits.keys(), (id) => (
                <Button
                  key={id}
                  type="button"
                  size="icon-lg"
                  variant="ghost"
                  aria-label={id}
                  aria-pressed={avatar === id}
                  onClick={() => {
                    onChange(id === defaultAvatar ? null : id);
                    setOpen(false);
                  }}
                >
                  <span
                    className={cn(
                      "rounded-full",
                      avatar === id && "ring-2 ring-ring ring-offset-2 ring-offset-popover",
                    )}
                  >
                    <BotAvatar avatar={id} large />
                  </span>
                </Button>
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                input.current?.click();
                setOpen(false);
              }}
            >
              <ImagePlusIcon />
              <T>Choose file</T>
            </Button>
          </div>
        </PopoverPopup>
      </Popover>
      {avatar !== defaultAvatar ? (
        <div className="absolute -end-1 -top-1">
          <Button
            size="icon-tiny"
            type="button"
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
