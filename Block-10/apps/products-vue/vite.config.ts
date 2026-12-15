import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { demoFaultServer } from "../../packages/contracts/demo-fault-server";
export default defineConfig({ plugins: [demoFaultServer("products"), vue()] });
