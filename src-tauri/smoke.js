window.addEventListener("DOMContentLoaded", async () => {
  const call = (op, a = {}) =>
    window.__TAURI_INTERNALS__.invoke("call", { op, a });
  const report = (a) => call("report", a);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (test) => {
    for (let i = 0; i < 160; i++) {
      if (await test()) return;
      await wait(100);
    }
    throw Error(
      "timeout " + test + " " + document.body.innerText.slice(0, 450),
    );
  };
  async function checkDesk(mode) {
    const root = document.querySelector(".editDesk");
    if (!root) throw Error("editor missing");
    const theme = getComputedStyle(root),
      shellStyle = getComputedStyle(root.closest(".shell"));
    for (const name of [
      "accent",
      "background",
      "sidebar",
      "panel",
      "highlight",
      "secondary",
      "text",
      "muted",
    ]) {
      if (
        !theme.getPropertyValue("--" + name) ||
        theme.getPropertyValue("--" + name) !==
          shellStyle.getPropertyValue("--" + name)
      )
        throw Error("theme mismatch " + name);
    }
    if (
      !getComputedStyle(
        root.querySelector(".renderAction"),
      ).backgroundImage.includes("linear-gradient(110deg")
    )
      throw Error("missing Starframe gradient");
    for (const small of [false, true]) {
      if (small) {
        root.style.width = "940px";
        root.style.height = "660px";
        root.style.flex = "none";
      }
      await wait(200);
      const el = (s) => root.querySelector(s);
      const box = el(".black").getBoundingClientRect();
      const overflow = [".top", ".work", ".controls", ".editTransport"].filter(
        (s) => el(s) && el(s).scrollWidth > el(s).clientWidth + 2,
      );
      await report({
        mode,
        width: root.clientWidth,
        height: root.clientHeight,
        preview: [box.width, box.height],
        overflow,
      });
      if (
        overflow.length ||
        box.height < 130 ||
        box.width < 300 ||
        !el(".timeScale") ||
        !el(".renderAction") ||
        root.scrollHeight > root.clientHeight + 3
      )
        throw Error("editor geometry " + mode);
    }
    root.removeAttribute("style");
    await wait(150);
  }
  window.addEventListener("error", (e) => report(String(e.message)));
  try {
    await report("started");
    if (localStorage.getItem("starframe.releaseSeen") !== "Starframe v1.1.0") {
      await until(() =>
        document
          .querySelector(".modal")
          ?.innerText.includes("Starframe v1.1.0"),
      );
      Array.from(document.querySelectorAll(".modal button"))
        .find((b) => b.innerText === "Got it")
        .click();
    }
    if ((await call("init")).prefs.sequenceTest) {
      const q = (s) => document.querySelector(s);
      const buttons = (text) =>
        Array.from(document.querySelectorAll("button")).find((b) =>
          b.innerText.includes(text),
        );
      const click = async (text) => {
        await until(() => buttons(text) && !buttons(text).disabled);
        buttons(text).click();
        await wait(220);
      };
      if (
        localStorage.getItem("unfinishedSequence") &&
        (await call("init")).prefs.sequences?.length
      ) {
        await until(() => q(".sequence"));
        const saved = (await call("init")).prefs.sequences[0];
        if (
          saved.parts.length !== 2 ||
          saved.parts[0].end !== 1 ||
          saved.parts[1].start !== 3
        )
          throw Error("draft cuts");
        await report("recovered two segments");
        await click("Adjust");
        const slider = q('[aria-label="brightness"]');
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        ).set.call(slider, "0.25");
        slider.dispatchEvent(new Event("input", { bubbles: true }));
        await wait(650);
        if (
          (await call("init")).prefs.sequences[0].parts[0].grade?.brightness !==
          0.25
        )
          throw Error("grade persistence");
        await click("Reset color");
        await click("Crop");
        const aspect = q(".inspector select");
        aspect.value = "1:1";
        aspect.dispatchEvent(new Event("change", { bubbles: true }));
        await wait(300);
        await click("Layers");
        await click("＋ Text");
        const text = q('textarea[aria-label="Overlay text"]');
        Object.getOwnPropertyDescriptor(
          HTMLTextAreaElement.prototype,
          "value",
        ).set.call(text, "Starframe");
        text.dispatchEvent(new Event("input", { bubbles: true }));
        await wait(400);
        const revised = (await call("init")).prefs.sequences[0];
        if (!revised.parts[0].crop || revised.layers[0].name !== "Starframe")
          throw Error("overlay or crop missing");
        await checkDesk("sequence");
        if (
          !q(".lane[data-kind=text]") ||
          q(".sequenceRail").children.length !== 2
        )
          throw Error("missing tracks");
        await report("text and crop saved");
        await click("Render preview");
        await until(
          () => q(".sequence video")?.readyState >= 2 || q(".sequence .danger"),
        );
        if (q(".sequence .danger"))
          throw Error(q(".sequence .danger").innerText);
        await report({ preview: q(".sequence video").duration });
        await click("← Library");
        await click("Drafts ·");
        await click("Test clip edit");
        await until(() => q(".sequence"));
        await click("← Library");
        const { prefs, clips } = await call("init");
        const part = { id: clips[0].id, start: 0, end: 1 };
        const clip = await call("sequence", {
          id: saved.id,
          parts: [part],
          shape: "Square",
          name: "square",
          folder: prefs.folder,
        });
        const combined = await call("sequence", {
          id: saved.id,
          parts: [part, { ...part, id: clip.id }],
          shape: "Vertical",
          fill: true,
          name: "combined",
          folder: prefs.folder,
        });
        const meta = await call("metadata", { id: combined.id });
        if (
          combined.parentIds.length !== 2 ||
          meta.width !== 1080 ||
          meta.height !== 1920 ||
          Math.abs(meta.duration - 2) > 0.12 ||
          meta.tracks.length !== 1
        )
          throw Error("sequence export");
        const path = clips[0].path.replace(/Test clip\.mp4$/, "tone.wav");
        const tone = await call("sound", { path, library: true });
        const listen = await call("sound", {
          path: tone.path,
          listen: true,
          length: 0.3,
        });
        if (!tone.path.includes("SFX") || !listen.startsWith("UklG"))
          throw Error("SFX import or preview");
        await report({ sound: tone.duration });
        const canvas = document.createElement("canvas");
        canvas.width = 120;
        canvas.height = 100;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ff00ff";
        ctx.fillRect(0, 0, 120, 100);
        const png = canvas.toDataURL().split(",")[1];
        const layers = [
          {
            kind: "image",
            png,
            start: 0.3,
            length: 0.7,
            x: 0,
            y: 0,
            opacity: 1,
          },
          {
            kind: "video",
            source: clip.id,
            start: 0.6,
            length: 0.8,
            width: 0.3,
            x: 0.5,
            y: 0.5,
            mute: true,
          },
          {
            kind: "audio",
            path: tone.path,
            start: 0.5,
            length: 1,
            offset: 0.25,
            gain: 0.5,
            solo: true,
          },
        ];
        const result = await call("sequence", {
          id: saved.id,
          parts: [
            { ...part, end: 2, crop: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 } },
          ],
          shape: "Custom",
          ratio: 2,
          name: "layers",
          folder: prefs.folder,
          layers,
        });
        const m = await call("metadata", { id: result.id });
        if (
          m.width !== 1920 ||
          m.height !== 960 ||
          result.parentIds.length !== 2
        )
          throw Error("composite dimensions or sources");
        await call("sequence", {
          id: saved.id,
          parts: [part],
          shape: "Landscape",
          name: "masks",
          folder: prefs.folder,
          layers: ["blur", "pixelate", "cover"].map((kind, i) => ({
            kind,
            start: 0.2,
            length: 0.5,
            x: i / 3,
            y: 0.25,
            width: 0.33,
            height: 0.5,
            background: "#ff00ff",
          })),
        });
        const adjusted = await call("sequence", {
          id: saved.id,
          parts: [
            {
              ...part,
              end: 4,
              speed: 2,
              grade: {
                brightness: 0.1,
                contrast: 1.1,
                saturation: 0,
                temperature: 0,
                exposure: 0.2,
              },
              fadeIn: 0.5,
              fadeOut: 0.5,
            },
          ],
          shape: "Landscape",
          name: "adjusted",
          folder: prefs.folder,
        });
        const adj = await call("metadata", { id: adjusted.id });
        if (Math.abs(adj.duration - 2) > 0.12) throw Error("speed");
        await report({
          adjusted: adj.duration,
          combined: meta.duration,
          layers: m.duration,
          success: true,
          exit: true,
        });
        return;
      }
      await until(() => q("article .poster img")?.naturalWidth);
      q("article").dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true }),
      );
      await click("New sequence");
      await until(() => q(".sequence"));
      const seek = async (t) => {
        const el = q('[aria-label="Sequence playhead"]');
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        ).set.call(el, String(t));
        el.dispatchEvent(new Event("input", { bubbles: true }));
        await wait(180);
      };
      await seek(1);
      await click("Split at playhead");
      await seek(3);
      await click("Split at playhead");
      await click("Remove segment");
      await click("Undo");
      await seek(2);
      await click("Remove segment");
      await click("Save draft");
      await until(() => q(".sequence .top small").innerText === "Saved");
      await report("simulating interrupted session");
      location.reload();
      return;
    }
    try {
      await report({ sharex: await call("test", { path: "" }) });
    } catch (e) {
      await report({ sharex: String(e) });
    }
    await until(
      () => document.querySelector("article .poster img")?.naturalWidth,
    );
    let { clips, prefs } = await call("init");
    let c = clips.find((x) => x.title === "Test clip");
    if (
      !c ||
      c.game !== "Deadlock" ||
      c.width !== 640 ||
      Math.abs(c.duration - 14) > 0.1
    )
      throw Error("Bad metadata " + JSON.stringify(c));
    await report({
      library: clips.length,
      game: c.game,
      codec: c.codec,
      poster: c.thumb,
    });
    const check = (ok, label) => {
      if (!ok) throw Error(label);
    };
    const one = (q) => document.querySelector(q);
    const changeInput = (el, value) => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const press = (el, key) =>
      el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    check(
      c.tracks.length === 3 && c.tracks[0].name === "Reference",
      "stream discovery " + JSON.stringify(c.tracks),
    );
    one(".gameRow").dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true }),
    );
    await until(() => one(".menu button"));
    one(".menu button").click();
    await until(() => one(".modal input")?.value === "Deadlock");
    one('.modal [title="Close"]').click();
    await until(() => !one(".modal"));
    await report("manage game passed");
    const pin = one('[title="Pin favorite"]');
    pin.click();
    await until(() => one('[title="Unpin favorite"]'));
    one('[title="Unpin favorite"]').click();
    const dropped = await call("drop_import", [c.path, prefs.folders[0]]);
    check(
      dropped.files[0].id === c.id && dropped.folders.length === 1,
      "drop references",
    );
    one("article").dispatchEvent(
      new MouseEvent("click", { ctrlKey: true, bubbles: true }),
    );
    await until(() => one("article.picked"));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await until(() => !one(".bulkBar"));
    await report("pin, drop references and selection passed");
    const rename = async (value, key) => {
      one(".clip-title").dispatchEvent(
        new MouseEvent("dblclick", { bubbles: true }),
      );
      await until(() => one(".rename"));
      const input = one(".rename");
      check(input.selectionEnd === input.value.length, "title selection");
      changeInput(input, value);
      if (key) press(input, key);
      else input.blur();
      await until(() => !one(".rename"));
    };
    await rename("Local title", "Enter");
    await until(() => one(".clip-title").textContent === "Local title");
    await rename("Discarded", "Escape");
    await wait(120);
    check(one(".clip-title").textContent === "Local title", "escape cancelled");
    await rename("Test clip");
    await until(() => one(".clip-title").textContent === "Test clip");
    check((await call("init")).clips[0].path === c.path, "filename unchanged");
    await report("inline enter, escape and blur passed");
    const clickText = (selector, text) =>
      Array.from(document.querySelectorAll(selector))
        .find((b) => b.innerText.trim() === text)
        .click();
    const poster = one("article .poster");
    poster.dispatchEvent(new MouseEvent("mouseenter"));
    await until(() => one(".hoverClip")?.currentTime > 0);
    check(one(".hoverClip").muted, "muted hover");
    poster.dispatchEvent(new MouseEvent("mouseleave"));
    check(!one(".hoverClip"), "hover cleanup");
    await report("muted hover and cleanup passed");
    one('aside [title="Games"]').click();
    await until(() => one(".gameCover")?.naturalWidth);
    one('aside [title="Library"]').click();
    await until(() => one(".toolbar"));
    clickText(".toolbar button", "Filters");
    await until(() => one(".savedRules"));
    one(".savedRules summary").click();
    const ruleName = one('[aria-label="Filter name"]');
    changeInput(ruleName, "Library test");
    await wait(150);
    clickText(".savedRules button", "Save preset");
    await until(() => ruleName.value === "");
    changeInput(ruleName, "Smart test");
    await wait(150);
    clickText(".savedRules button", "Save smart collection");
    await until(() => ruleName.value === "");
    one('aside [title="Collections"]').click();
    await until(() => one(".smartCard"));
    check(one(".smartCard").innerText.includes("Smart test"), "smart card");
    one(".smartCard").click();
    await until(() => one("article"));
    check((await call("init")).prefs.rules.length === 2, "saved filters");
    await report("game artwork, presets and smart collection passed");
    one('article [title="Share"]').click();
    await until(() => one(".modal"));
    check(
      prefs.offlineMode
        ? one(".modal").innerText.includes("Offline mode")
        : one(".modal").innerText.includes("ShareX") &&
            one(".modal").innerText.includes("YouTube"),
      "share choices",
    );
    one('.modal [title="Close"]').click();
    await until(() => !one(".modal"));
    await report({ sharing: "ok", offline: !!prefs.offlineMode });
    try {
      const games = await call("steam_search", { query: "Deadlock" });
      check(
        games.some((x) => x.id === 1422450),
        "game search",
      );
      const first = await call("steam_icon", { appId: 1422450 });
      const second = await call("steam_icon", { appId: 1422450 });
      check(first.src === second.src && second.cached, "icon cache");
      await until(() => one("article img.glyph")?.naturalWidth);
      await report({
        steam: "OK",
        icon: one("article img.glyph").naturalWidth,
      });
    } catch (e) {
      if (prefs.offlineMode)
        check(String(e).includes("Offline mode"), "offline guard");
      await report({ steamError: String(e) });
    }
    if (!prefs.offlineMode) {
      const setting = (name) =>
        Array.from(document.querySelectorAll(".settings .setting")).find(
          (row) => row.textContent.includes(name),
        );
      const openSettings = async () => {
        one('aside [title="Settings"]').click();
        await until(
          () =>
            setting("Preferred provider") &&
            setting("Launch at Windows startup")?.querySelector("input"),
        );
      };
      const library = async () => {
        one('aside [title="Library"]').click();
        await until(() => one('article [title="Share"]'));
      };
      await openSettings();
      clickText(".settings button", "Storage usage dashboard");
      await until(() => one(".storageGrid"));
      clickText(".modal button", "Check for duplicates");
      await until(() => one(".modal").innerText.includes("identical groups"));
      one('.modal [title="Close"]').click();
      await until(() => !one(".modal"));
      await report("storage dashboard passed");
      const shortcut = one('.settings input[readonly][value="I"]');
      check(!!shortcut, "trim shortcut field");
      shortcut.dispatchEvent(
        new KeyboardEvent("keydown", { key: "j", bubbles: true }),
      );
      await until(
        async () => (await call("init")).prefs.editorKeys?.start === "j",
      );
      clickText(".settings button", "Reset shortcuts");
      await until(
        async () => (await call("init")).prefs.editorKeys?.start === "i",
      );
      await report("shortcut persistence passed");
      for (const [label, needle] of [
        ["What's new", "Starframe v1.1.0"],
        ["Starframe license", "Starframe Personal Use License"],
        ["Terms of Use", "Limitation of liability"],
        ["Privacy policy", "YouTube API Services"],
        ["Third-party licenses", "FFmpeg"],
      ]) {
        clickText(".settings button", label);
        await until(() => one(".modal")?.innerText.includes(needle));
        if (label === "Third-party licenses") {
          one(".modal summary").click();
          await until(() =>
            one(".modal").innerText.includes("GNU GENERAL PUBLIC LICENSE"),
          );
        }
        one('.modal [title="Close"]').click();
        await until(() => !one(".modal"));
      }
      await report("changelog and legal pages passed");
      const privacy = setting("Default upload privacy").querySelector("select");
      check(privacy.value === "private", "private default");
      privacy.value = "unlisted";
      privacy.dispatchEvent(new Event("change", { bubbles: true }));
      await wait(150);
      const template = one('[aria-label="Automatic description template"]');
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      ).set.call(template, "{title} • {game} / {tags}");
      template.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(400);
      const savedDefaults = (await call("init")).prefs;
      check(
        savedDefaults.descriptionTemplate === "{title} • {game} / {tags}" &&
          savedDefaults.uploadPrivacy === "unlisted",
        "saved YouTube defaults",
      );
      await report("YouTube settings persistence passed");
      await library();
      for (const provider of ["ShareX", "YouTube", "Ask every time"]) {
        await openSettings();
        const select = setting("Preferred provider").querySelector("select");
        select.value = provider;
        select.dispatchEvent(new Event("change", { bubbles: true }));
        await library();
        one('article [title="Share"]').click();
        await until(() => one(".modal"));
        const menu = one(".modal").innerText;
        check(
          menu.includes("ShareX") === (provider !== "YouTube") &&
            menu.includes("YouTube") === (provider !== "ShareX"),
          "provider " + provider,
        );
        one('.modal [title="Close"]').click();
        await until(() => !one(".modal"));
      }
      await openSettings();
      setting("Enable native YouTube").querySelector("input").click();
      await until(
        () =>
          !setting("Preferred provider").innerText.includes("YouTube") &&
          !one(".settings").innerText.includes("Connect YouTube"),
      );
      setting("Offline mode").querySelector("input").click();
      await library();
      await wait(250);
      const saved = (await call("init")).prefs;
      check(
        saved.offlineMode &&
          !saved.nativeYoutube &&
          saved.provider === "Ask every time",
        "settings persistence",
      );
      if (saved.icons?.Deadlock) {
        await until(() => one("article img.glyph")?.naturalWidth);
        await report("cached artwork available offline");
      }
      await openSettings();
      setting("Enable native YouTube").querySelector("input").click();
      setting("Offline mode").querySelector("input").click();
      await library();
      await report("all provider routes passed");
    }
    document.querySelector('article [title="Play"]').click();
    await until(() => document.querySelector("video")?.readyState >= 2);
    let v = document.querySelector("video");
    await v.play();
    await until(() => v.currentTime > 0.25);
    v.pause();
    v.currentTime = 2;
    await until(() => !v.seeking);
    await report({ play: v.currentTime, videoWidth: v.videoWidth });
    one('[title="Loop playback"]').click();
    await until(() => v.loop);
    v.currentTime = v.duration - 0.2;
    await v.play();
    await until(() => v.currentTime < 1 && !v.paused);
    v.pause();
    v.currentTime = 2;
    await until(() => !v.seeking);
    one(".player .top button").click();
    await until(() => one('article [title="Play"]'));
    one('article [title="Play"]').click();
    await until(() => document.querySelector(".player video")?.readyState >= 2);
    v = one(".player video");
    await until(() => Math.abs(v.currentTime - 2) < 0.2);
    await report("loop and remembered playback passed");
    await report({
      width: innerWidth,
      overflow: document.documentElement.scrollWidth > innerWidth,
      controls:
        document.querySelector(".controls").scrollWidth >
        document.querySelector(".controls").clientWidth,
    });
    Array.from(document.querySelectorAll("button"))
      .find((x) => x.textContent.includes("Edit clip"))
      .click();
    await until(() => document.querySelectorAll(".strip img").length >= 3);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "i" }));
    await until(() =>
      document.querySelector(".timeline").textContent.includes("00:12"),
    );
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "z", ctrlKey: true }),
    );
    await until(() =>
      document.querySelector(".timeline").textContent.includes("00:14"),
    );
    await checkDesk("trim");
    await report("timeline and undo passed");
    const btn = (text) =>
      Array.from(document.querySelectorAll("button")).find((b) =>
        b.innerText.includes(text),
      );
    btn("Export ·").click();
    await until(() => one('[aria-label="Load preset"]'));
    const preset = one('[aria-label="Load preset"]');
    preset.value = "Discord · 10 MB";
    preset.dispatchEvent(new Event("change", { bubbles: true }));
    await until(() => one(".modal").innerText.includes("10 MB maximum"));
    const nm = one('[placeholder="Preset name"]');
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(nm, "Saved test");
    nm.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(180);
    btn("Save preset").click();
    await wait(400);
    check(
      (await call("init")).prefs.exportPresets[0].limit === "10",
      "saved preset",
    );
    btn("Add to queue").click();
    await until(() => !one(".modal"));
    await wait(400);
    await until(() => !btn("Export queue · 1") && one(".player"));
    await report("saved export preset and queue submitted");
    await wait(3000);
    check(document.querySelectorAll(".track").length === 3, "track UI");
    function timestamp(i, time) {
      const el = document.querySelectorAll(".inspector .fields input")[i];
      el.focus();
      changeInput(el, time);
      el.blur();
    }
    changeInput(one(".seek input"), "0");
    await until(() => !v.seeking && v.currentTime < 0.1);
    one('[title="Play / pause"]').click();
    await until(() => v.currentTime > 8.6);
    check(
      Array.from(document.querySelectorAll("meter")).every(
        (m) => m.value > 0.1,
      ),
      "silent second audio block",
    );
    v.pause();
    await report("eight-second boundary passed");
    check(
      !!localStorage.getItem("starframe.trimRecovery"),
      "trim recovery saved",
    );
    const sync = one('.track input[type="number"]');
    const offset = (n) => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(sync, String(n));
      sync.dispatchEvent(new Event("input", { bubbles: true }));
    };
    offset(150);
    await until(() => sync.value === "150");
    clickText(".mixer button", "Save defaults");
    await until(
      async () =>
        (await call("init")).prefs.mixerDefaults?.[0]?.offsetMs === 150,
    );
    offset(0);
    await until(() => sync.value === "0");
    await report("audio sync and defaults passed");
    timestamp(0, "1");
    await until(() => one(".seek input").max === "13");
    timestamp(1, "4");
    await until(() => one(".seek input").max === "3");
    changeInput(one(".seek input"), "1.5");
    await until(() => Math.abs(v.currentTime - 2.5) < 0.01 && !v.seeking);
    await report({
      relative: one(".seek input").value,
      source: v.currentTime,
      duration: one(".seek input").max,
    });
    one('[title="Play / pause"]').click();
    await until(() => !v.paused);
    await until(() =>
      Array.from(document.querySelectorAll("meter")).every(
        (x) => x.value > 0.1,
      ),
    );
    document.querySelectorAll('.track [title="Mute track"]')[1].click();
    await until(() => document.querySelectorAll("meter")[1].value === 0);
    await until(() => v.paused && Math.abs(v.currentTime - 4) < 0.03);
    one('[title="Play / pause"]').click();
    await until(() => !v.paused && v.currentTime < 1.8);
    document.querySelectorAll('.track [title="Solo track"]')[0].click();
    await until(
      () =>
        one("meter").value > 0.1 &&
        document.querySelectorAll("meter")[2].value === 0,
    );
    v.pause();
    await report({
      preview: "meter mute solo restart passed",
      source: v.currentTime,
    });
    const label = one(".track input.grow");
    changeInput(label, "Edited channel");
    await wait(500);
    check(
      (await call("init")).clips[0].mix[0].name === "Edited channel",
      "save channel name",
    );
    const a = {
      id: c.id,
      start: 1,
      end: 4,
      volume: 1,
      name: "precise-" + Date.now(),
      folder: prefs.folder,
      format: "mp4",
    };
    for (const format of ["gif", "m4a", "mp4"]) {
      const file = await call("export", {
        ...a,
        format,
        name: "preset-" + format,
        videoRate: 1100,
        audioRate: 96,
        limitBytes: 10000000,
      });
      check(file.path.endsWith("." + format), "preset " + format);
    }
    for (const fast of [false, true]) {
      const file = await call("export", { ...a, fast, name: a.name + fast });
      check(file.parentId === c.id, "parent link");
      const meta = await call("thumb", { id: file.id });
      if (Math.abs(meta.duration - 3) > 0.35 || !meta.edited)
        throw Error("bad export " + JSON.stringify(meta));
      await report({ fast, duration: meta.duration });
    }
    const mix = c.tracks.map((x, i) => ({
      ...x,
      gain: i === 1 ? 0.5 : 1,
      enabled: i !== 2,
      mute: false,
      solo: false,
    }));
    for (const [name, separate, channels, expected] of [
      ["mix", false, mix, 1],
      ["split", true, mix, 2],
      ["muted", false, mix.map((x, i) => ({ ...x, mute: i === 1 })), 1],
      ["solo", false, mix.map((x, i) => ({ ...x, solo: i === 1 })), 1],
      ["silent", false, mix.map((x) => ({ ...x, enabled: false })), 0],
    ]) {
      const file = await call("export", {
        ...a,
        name,
        separate,
        mix: channels,
      });
      const meta = await call("metadata", { id: file.id });
      check(
        meta.tracks.length === expected && Math.abs(meta.duration - 3) < 0.04,
        "wrong streams " + name + " " + JSON.stringify(meta),
      );
      await report({
        name,
        tracks: meta.tracks.length,
        duration: meta.duration,
      });
    }
    const reject = async (op, a) => {
      try {
        await call(op, a);
      } catch (e) {
        await report({ rejected: op, message: String(e) });
        return;
      }
      throw Error("Allowed " + op);
    };
    await reject("export", {
      ...a,
      folder: c.path.slice(0, c.path.lastIndexOf("\\")),
      name: "Test clip",
    });
    await reject("delete", { id: c.id });
    await reject("share", { id: c.id });
    await reject("upload", { id: c.id });
    await reject("test", { path: "Z:\\missing\\ShareX.exe" });
    const temp = await call("compat", { id: c.id });
    await report({ preview: temp });
    await call("release", { id: c.id });
    const renamed = await call("rename_file", {
      id: c.id,
      name: "Retitled",
      confirmed: c.path,
    });
    await call("rename_file", {
      id: c.id,
      name: "Test clip",
      confirmed: renamed.path,
    });
    one(".player .top button").click();
    await until(() => one("article"));
    await report({ refresh: true });
    await until(() => btn("Export queue · 0"));
    btn("Export queue · 0").click();
    await until(() => one(".job")?.innerText.includes("Completed"));
    one('.modal [title="Close"]').click();
    await until(() => !one(".modal"));
    await report("queue completed");
    await until(() => document.querySelectorAll("article").length > 2);
    await wait(350);
    const all = () =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "a", ctrlKey: true }),
      );
    const apply = async (name) => {
      all();
      await until(() => one(".bulkBar select"));
      const select = one(".bulkBar select");
      select.value = name;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await wait(120);
      one(".bulkBar button.primary").click();
    };
    await apply("Favorite");
    await wait(1500);
    check(
      (await call("init")).clips.every((x) => x.favorite),
      "bulk favorite",
    );
    check(
      one(".bulkBar").offsetHeight < 120 &&
        one(".bulkBar").getBoundingClientRect().bottom <=
          one("article").getBoundingClientRect().top + 1,
      "bulk layout",
    );
    const assign = async (name) => {
      one("article").dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true }),
      );
      await until(() => one(".menu"));
      Array.from(document.querySelectorAll(".menu button"))
        .find((b) => b.innerText.includes("Change game"))
        .click();
      await until(() => one('input[name="game"]'));
      const input = one('input[name="game"]');
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(input, name);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(100);
      one(".modal form button.primary").click();
      await until(() => !one(".modal"));
    };
    await assign("Bulk check");
    check(
      (await call("init")).clips.every((x) => x.game === "Bulk check"),
      "bulk game",
    );
    await assign("Single check");
    check(
      (await call("init")).clips.filter((x) => x.game === "Single check")
        .length === 1,
      "single game",
    );
    await report("selection and game reassignment passed");
    await apply("Edit together");
    await until(() => one('[aria-label="Project clips"]'));
    await until(() => one(".projectReel button"));
    await checkDesk("project");
    const project = one('[aria-label="Project clips"]');
    const next = project.options[1].value;
    document.querySelectorAll(".projectReel button")[1].click();
    await until(() => one('[aria-label="Project clips"]')?.value === next);
    one(".player .top button").click();
    await until(() => one("article"));
    await report("bulk favorite and project passed");
    const edit = Array.from(document.querySelectorAll("article")).find(
      (el) => el.title !== "Test clip",
    );
    edit.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    await until(() =>
      one(".menu")?.innerText.includes("View Original Recording"),
    );
    one(".outside").click();
    await until(() => !one(".menu"));
    await report("parent menu passed");
    const path = prefs.folder;
    const backup = await call("backup", { path });
    const settings = await call("settings_export", { path });
    await call("save", { ...prefs, nativeYoutube: false });
    await reject("find_client", {});
    await reject("upload", { id: c.id });
    await call("patch", { id: c.id, title: "Temporary" });
    await call("restore", { path: backup });
    check(
      (await call("init")).clips.find((x) => x.id === c.id).title ===
        "Test clip",
      "restored clip",
    );
    const portable = await call("settings_import", { path: settings });
    check(
      !("folders" in portable) && !("startup" in portable),
      "portable settings",
    );
    await report({ success: true, exit: true });
  } catch (e) {
    await report({ error: String(e), exit: true });
  }
});
