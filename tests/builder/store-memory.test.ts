import { MemoryStore } from "./sim";
import { storeContract } from "./store-contract";

storeContract("в памяти", () => new MemoryStore());
