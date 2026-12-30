import request from "supertest";
import {
  jest,
  describe,
  beforeEach,
  afterEach,
  it,
  expect,
} from "@jest/globals";

type QueryResult = {
  rows: { "?column?": number }[];
};

const mockQuery = jest.fn() as jest.MockedFunction<() => Promise<QueryResult>>;

mockQuery.mockImplementation(async () => ({ rows: [] }));

const mockConnect = jest.fn<() => Promise<void>>(async () => {});
const mockRelease = jest.fn<() => void>(() => {});

const mockPing = jest.fn() as jest.MockedFunction<() => Promise<string>>;

mockPing.mockImplementation(async () => "PONG");

jest.mock("pg", () => ({
  Pool: jest.fn().mockImplementation(() => ({
    on: jest.fn(),
    connect: jest.fn().mockImplementation(async () => {
      await mockConnect();
      return { query: mockQuery, release: mockRelease };
    }),
  })),
}));

jest.mock("redis", () => ({
  createClient: jest.fn().mockImplementation(() => ({
    on: jest.fn(),
    isReady: true,
    isOpen: true,
    connect: jest.fn(),
    ping: mockPing,
  })),
}));

import { app } from "../src/server";

describe("GET /api/v1/health", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("returns 200 when Postgres and Redis are healthy", async () => {
    mockQuery.mockImplementationOnce(async () => ({
      rows: [{ "?column?": 1 }],
    }));
    mockPing.mockImplementationOnce(async () => "PONG");

    const res = await request(app).get("/api/v1/health");

    expect(res.status).toBe(200);
    expect(res.body.checks).toEqual({
      database: "connected",
      redis: "connected",
    });
  });

  it("returns 503 when Postgres fails but still checks Redis", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});

    mockQuery.mockImplementationOnce(async () => {
      throw new Error("db down");
    });
    mockPing.mockImplementationOnce(async () => "PONG");

    const res = await request(app).get("/api/v1/health");

    expect(res.status).toBe(503);
    expect(res.body.checks).toEqual({
      database: "disconnected",
      redis: "connected",
    });
  });
});
