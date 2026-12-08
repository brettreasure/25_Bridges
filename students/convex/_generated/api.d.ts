/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as adminActions from "../adminActions.js";
import type * as adminGuard from "../adminGuard.js";
import type * as adminUsers from "../adminUsers.js";
import type * as attendanceRecords from "../attendanceRecords.js";
import type * as auth from "../auth.js";
import type * as classSessions from "../classSessions.js";
import type * as dashboard from "../dashboard.js";
import type * as duolingo from "../duolingo.js";
import type * as historicalImport from "../historicalImport.js";
import type * as http from "../http.js";
import type * as importSession from "../importSession.js";
import type * as lessons from "../lessons.js";
import type * as lessonsAdmin from "../lessonsAdmin.js";
import type * as levelForm from "../levelForm.js";
import type * as levels from "../levels.js";
import type * as lib_attendanceMerge from "../lib/attendanceMerge.js";
import type * as lib_cambridgeResults from "../lib/cambridgeResults.js";
import type * as lib_csv from "../lib/csv.js";
import type * as lib_engooLevels from "../lib/engooLevels.js";
import type * as lib_historicalNames from "../lib/historicalNames.js";
import type * as lib_lessons from "../lib/lessons.js";
import type * as lib_levels from "../lib/levels.js";
import type * as lib_matching from "../lib/matching.js";
import type * as lib_passwordRule from "../lib/passwordRule.js";
import type * as lib_teacher from "../lib/teacher.js";
import type * as mergeDuplicateSessions from "../mergeDuplicateSessions.js";
import type * as people from "../people.js";
import type * as portal from "../portal.js";
import type * as portalGuard from "../portalGuard.js";
import type * as reviewQueue from "../reviewQueue.js";
import type * as study from "../study.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  adminActions: typeof adminActions;
  adminGuard: typeof adminGuard;
  adminUsers: typeof adminUsers;
  attendanceRecords: typeof attendanceRecords;
  auth: typeof auth;
  classSessions: typeof classSessions;
  dashboard: typeof dashboard;
  duolingo: typeof duolingo;
  historicalImport: typeof historicalImport;
  http: typeof http;
  importSession: typeof importSession;
  lessons: typeof lessons;
  lessonsAdmin: typeof lessonsAdmin;
  levelForm: typeof levelForm;
  levels: typeof levels;
  "lib/attendanceMerge": typeof lib_attendanceMerge;
  "lib/cambridgeResults": typeof lib_cambridgeResults;
  "lib/csv": typeof lib_csv;
  "lib/engooLevels": typeof lib_engooLevels;
  "lib/historicalNames": typeof lib_historicalNames;
  "lib/lessons": typeof lib_lessons;
  "lib/levels": typeof lib_levels;
  "lib/matching": typeof lib_matching;
  "lib/passwordRule": typeof lib_passwordRule;
  "lib/teacher": typeof lib_teacher;
  mergeDuplicateSessions: typeof mergeDuplicateSessions;
  people: typeof people;
  portal: typeof portal;
  portalGuard: typeof portalGuard;
  reviewQueue: typeof reviewQueue;
  study: typeof study;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
