import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { demoFaultServer } from "../../packages/contracts/demo-fault-server";
export default defineConfig({ plugins: [demoFaultServer("cart"), svelte()] });
