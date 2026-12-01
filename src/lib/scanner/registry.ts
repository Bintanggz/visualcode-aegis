import { AppError } from "@/lib/errors";
import type { ScannerModule, ScannerModuleId } from "@/lib/scanner/types";

export class ScannerRegistry {
  private readonly modules = new Map<ScannerModuleId, ScannerModule>();

  register(scannerModule: ScannerModule): this {
    if (this.modules.has(scannerModule.id)) {
      throw new AppError(
        "BAD_REQUEST",
        `Scanner module "${scannerModule.id}" is already registered.`,
        400
      );
    }
    this.modules.set(scannerModule.id, scannerModule);
    return this;
  }

  unregister(id: ScannerModuleId): boolean {
    return this.modules.delete(id);
  }

  get(id: ScannerModuleId): ScannerModule | undefined {
    return this.modules.get(id);
  }

  has(id: ScannerModuleId): boolean {
    return this.modules.has(id);
  }

  list(): ScannerModule[] {
    return Array.from(this.modules.values());
  }

  clear(): void {
    this.modules.clear();
  }
}
