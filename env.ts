import dotenv from "dotenv";

dotenv.config();
// Written by the deploy from the repository's secrets (.github/workflows/deploy.yml).
dotenv.config({ path: ".env.payments" });
dotenv.config({ path: ".env.channels" });
