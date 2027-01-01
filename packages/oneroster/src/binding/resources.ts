import { z } from "zod";
import { extension, id, standardFields } from "./common.js";

const role = z.union([
  z.enum(["administrator", "aide", "guardian", "parent", "proctor", "relative", "student", "teacher"]),
  extension.refine((value) => !/[,\r\ud800-\udfff]/u.test(value))
]);

export const resources = {
  "classResources.csv": z.object({
    ...standardFields("classResources"),
    title: z.string().optional(),
    classSourcedId: id<"classes">(),
    resourceSourcedId: id<"resources">()
  }),
  "courseResources.csv": z.object({
    ...standardFields("courseResources"),
    title: z.string().optional(),
    courseSourcedId: id<"courses">(),
    resourceSourcedId: id<"resources">()
  }),
  "userResources.csv": z.object({
    ...standardFields("userResources"),
    userSourcedId: id<"users">(),
    orgSourcedId: id<"orgs">().optional(),
    classSourcedId: id<"classes">().optional(),
    resourceSourcedId: id<"resources">()
  }),
  "resources.csv": z.object({
    ...standardFields("resources"),
    vendorResourceId: z.string().min(1).brand<"VendorResourceId">(),
    title: z.string().optional(),
    roles: z.array(role).default([]),
    importance: z.enum(["primary", "secondary"]).optional(),
    vendorId: z.string().brand<"VendorId">().optional(),
    applicationId: z.string().brand<"ApplicationId">().optional()
  })
};
