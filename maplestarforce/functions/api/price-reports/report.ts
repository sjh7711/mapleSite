import { adminJson } from "../../_lib/starforce-admin";

// Old cached pages must not continue to write a second set of samples.
export const onRequest: PagesFunction<Env> = () => adminJson({accepted:0},410);
