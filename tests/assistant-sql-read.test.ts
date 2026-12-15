import { describe, expect, it } from "vitest";
import { checkSelect, plainValue, toTable } from "@/lib/assistant/sql-read";

describe("what the assistant may ask the database", () => {
  it.each([
    "SELECT name FROM Employee",
    "select count(*) from User;",
    "WITH x AS (SELECT 1 a) SELECT * FROM x",
    "SELECT name, role FROM User WHERE active = 1",
    "SELECT * FROM `Leave` WHERE reason LIKE '%update; into -- # @%'",
    "SELECT REPLACE(name, 'a', 'b') FROM Employee WHERE updatedAt > '2026-01-01'",
  ])("accepts %s", (sql) => expect(checkSelect(sql).ok).toBe(true));

  it.each([
    ["a write", "DELETE FROM Employee"],
    ["a write hidden behind a read", "SELECT 1; DROP TABLE Employee"],
    ["a file written by the server", "SELECT name FROM Employee INTO OUTFILE 'C:/x.txt'"],
    ["a file read by the server", "SELECT LOAD_FILE('C:/x.env')"],
    ["a lock", "SELECT id FROM Employee FOR UPDATE"],
    ["an executable comment", "SELECT 1 /*!50000 INTO OUTFILE 'x' */"],
    ["a server variable", "SELECT @@datadir"],
    ["a hang", "SELECT SLEEP(100)"],
    ["the server's own tables", "SELECT * FROM `mysql`.`user`"],
    ["a password hash", "SELECT passwordHash AS x FROM User"],
    ["a password hash in other letters", "SELECT `PASSWORDHASH` FROM User"],
    ["everything of a table with secrets", "SELECT * FROM User"],
    ["everything of it through an alias", "WITH t(a,b,c) AS (SELECT u.* FROM `User` u) SELECT a FROM t"],
    ["another admin's conversation", "SELECT content FROM AssistantMessage"],
    ["nothing", "  "],
    ["something that is not text", 5],
  ])("refuses %s", (_n, sql) => expect(checkSelect(sql).ok).toBe(false));
});

describe("values from the database", () => {
  it("become plain JSON", () => {
    expect(plainValue(BigInt(12))).toBe(12);
    expect(plainValue(new Date("2026-12-15T00:00:00Z"))).toBe("2026-12-15");
    expect(plainValue(new Date("2026-12-15T05:54:40Z"))).toBe("2026-12-15T05:54:40.000Z");
    expect(plainValue({ toString: () => "1250.5" })).toBe(1250.5);
    expect(plainValue(["a"])).toBe('["a"]');
    expect(plainValue(undefined)).toBeNull();
  });
  it("keep the order of the columns", () => expect(toTable([{ b: 1, a: "x" }])).toEqual({ columns: ["b", "a"], rows: [[1, "x"]] }));
});
