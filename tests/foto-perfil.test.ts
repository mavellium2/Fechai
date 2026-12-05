import { describe, expect, it } from "vitest";
import { sniffAvatar } from "@/modules/account/avatar-file";

const bytes = (...values: number[]) => new Uint8Array(values);

describe("foto de perfil: tipo pelo conteúdo", () => {
  it("aceita JPEG, PNG e WebP", () => {
    expect(sniffAvatar(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniffAvatar(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png");
    expect(sniffAvatar(bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50))).toBe("image/webp");
  });

  it("recusa SVG, HTML, arquivo vazio e RIFF que não é WebP", () => {
    expect(sniffAvatar(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(sniffAvatar(new TextEncoder().encode("<!doctype html>"))).toBeNull();
    expect(sniffAvatar(bytes())).toBeNull();
    expect(sniffAvatar(bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45))).toBeNull();
  });
});
