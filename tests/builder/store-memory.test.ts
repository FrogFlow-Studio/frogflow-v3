import { MemoryStore } from "./memory";
import { storeContract } from "./store-contract";

storeContract("в памяти", () => new MemoryStore());
