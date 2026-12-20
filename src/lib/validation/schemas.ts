import { z } from "zod";

export const loginSchema = z.object({
  baseUrl: z.string().url().transform((value) => value.replace(/\/$/, "")),
  username: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(1024)
});

export const courseSchema = z.object({
  id: z.string().min(1), code: z.string(), name: z.string().min(1), remoteUrl: z.string().min(1)
});
