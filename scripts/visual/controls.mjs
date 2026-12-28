// Mutations live only in the test frame and are discarded on navigation.
export const controls = [
  {
    name: "key",
    expected: ["missing-key", "h2"],
    seed: async ({ panel }, phase) => {
      if (phase === "initial")
        await panel.locator("h2").evaluate((el) => (el.textContent = "missing.title"));
    },
  },
  {
    name: "overlay",
    expected: ["covered", "common.apply"],
    seed: async ({ apply }, phase) => {
      if (phase === "editing")
        await apply.evaluate((el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          const cover = document.createElement("div");
          cover.style.cssText = `position:fixed;z-index:100;background:black;left:${x}px;top:${y}px;width:${width}px;height:${height}px`;
          document.body.append(cover);
        });
    },
  },
  {
    name: "blur",
    expected: ["focus", "common.cancel"],
    seed: async ({ cancel }, phase) => {
      if (phase === "editing")
        await cancel.evaluate((el) => el.addEventListener("focus", () => el.blur()));
    },
  },
  {
    name: "clip",
    expected: ["clipped", "common.apply"],
    seed: async ({ apply }, phase) => {
      if (phase === "editing")
        await apply.evaluate(
          (el) => (el.style.cssText = "width:30px;white-space:nowrap;overflow:hidden"),
        );
    },
  },
  {
    name: "overflow",
    expected: ["overflow", "html"],
    seed: async ({ panel }, phase) => {
      if (phase === "initial") await panel.evaluate((el) => (el.style.width = "1300px"));
    },
  },
  {
    name: "table-scroll",
    seed: async ({ panel }, phase) => {
      if (phase === "initial")
        await panel.locator(".rates").evaluate((el) => {
          el.style.overflowX = "auto";
          el.querySelector("table").style.minWidth = "1200px";
          el.scrollLeft = 80;
          if (!el.scrollLeft) throw Error("Table did not scroll");
        });
    },
  },
];
