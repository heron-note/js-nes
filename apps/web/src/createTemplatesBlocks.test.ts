// @vitest-environment jsdom
/**
 * Phase C: platformer テンプレのブロック種の等価性テスト。
 * capture（Blockly の一時ワークスペース生成）は DOM が要るため、このファイルだけ jsdom で回す。
 * ブロックから生成されるコードが、従来の手書き legacyCode と（空白を除いて）一致することを固定する。
 * テンプレ側のコードを変えたら、ここも合わせて直すこと（ドリフト検出が目的）。
 */
import { compile } from "@js-nes/dsl-compiler";
import { describe, expect, it } from "vitest";
import {
  capturePartBlockState,
  isEmptyBlockState,
  loadPlatformerCoinPartBlocks,
} from "./blocks/blockEditor.js";
import { PART_TOOLBOX } from "./blocks/toolbox.js";
import { buildTemplateProjectV3 } from "./createTemplates.js";
import { dslHeroPlatformerMove, dslHitBox, dslHitNearX } from "./gameKit.js";
import { buildProjectAssets, buildProjectSequences, buildProjectSource } from "./projectBuild.js";
import { buildBackgroundTilesFromV3 } from "./projectBackground.js";
import { projectV3ToV2 } from "./projectBuildV3.js";
import type { ProjectV3 } from "./projectV3.js";

const norm = (s: string): string => s.replace(/\s+/g, "");

function charByName(p: ProjectV3, name: string) {
  const id = p.characterOrder.find((cid) => p.characters[cid]?.name === name);
  return p.characters[id!]!;
}

function sceneByName(p: ProjectV3, name: string) {
  const id = p.sceneOrder.find((sid) => p.scenes[sid]?.name === name);
  return p.scenes[id!]!;
}

const GOOMBA_CODE = [
  "field x = 160;",
  "field y = 180;",
  "field goingRight = 0;",
  "field hx = 0;",
  "field hy = 0;",
  "",
  "behavior move(self) {",
  "  if (self.goingRight) { self.x += 1; } else { self.x -= 1; }",
  "  if (self.x > 220) { self.goingRight = 0; }",
  "  if (self.x < 80) { self.goingRight = 1; }",
  "  drawSprite(1, self.x, self.y, 0, 1);",
  "}",
].join("\n");

const COIN_CODE = [
  "field x = 100;",
  "field y = 140;",
  "field taken = 0;",
  "field hx = 0;",
  "field hy = 0;",
  "",
  "behavior move(self) {",
  "  if (self.taken) { } else { drawSprite(2, self.x, self.y, 0, 0); }",
  "}",
].join("\n");

const GROUND_CODE = [
  "field x = 0;",
  "field y = 188;",
  "",
  "behavior move(self) {",
  ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `  drawSprite(${10 + i}, ${16 + i * 32}, self.y, 0, 1);`),
  "}",
].join("\n");

const TITLE_CODE = [
  "instance titleHero: Hero;",
  "",
  "function init() {",
  "  setPalette(0, 1, 33, 0, 0);",
  "  setSpritePalette(0, 1, 34, 0, 0);",
  "  fillBackground(0);",
  "  titleHero.x = 120;",
  "  titleHero.y = 140;",
  "}",
  "",
  "function update() {",
  "  Hero.move(titleHero);",
  "  if (btn.start_just_pressed) { gotoScene(Main); }",
  "}",
].join("\n");

function mainCode(hurtFrames: number): string {
  return [
    "instance hero: Hero;",
    "instance goomba: Goomba;",
    "instance coin: Coin;",
    "instance ground: Ground;",
    "",
    "function init() {",
    "  setPalette(0, 1, 33, 0, 0);",
    "  setSpritePalette(0, 1, 34, 0, 0);",
    "  setSpritePalette(1, 1, 22, 0, 0);",
    "  fillBackground(1);",
    "  setScroll(0, 0);",
    "  hero.x = 40;",
    "  hero.y = 180;",
    "  hero.hurt = 0;",
    "  coin.taken = 0;",
    "  playSound(StageBgm);",
    "}",
    "",
    "function update() {",
    "  Hero.move(hero);",
    "  Goomba.move(goomba);",
    "  Coin.move(coin);",
    "  Ground.move(ground);",
    "  setScroll(hero.x, 0);",
    "  if (coin.taken) { } else {",
    dslHitBox("hero", "coin", 16, ["coin.taken = 1;", "playSound(CoinGet);"]),
    "  }",
    "  if (hero.hurt) { } else {",
    dslHitBox("hero", "goomba", 16, [
      `hero.hurt = ${hurtFrames};`,
      "hero.x = 40;",
      "playSound(Hurt);",
    ]),
    "  }",
    "  if (coin.taken) {",
    "    if (btn.start_just_pressed) { gotoScene(Clear); }",
    "  }",
    "}",
  ].join("\n");
}

const CLEAR_CODE = [
  "instance clearHero: Hero;",
  "",
  "function init() {",
  "  setPalette(0, 1, 33, 0, 0);",
  "  setSpritePalette(0, 1, 34, 0, 0);",
  "  fillBackground(0);",
  "  clearHero.x = 120;",
  "  clearHero.y = 120;",
  "  playTone(0, 35, 20);",
  "}",
  "",
  "function update() {",
  "  Hero.move(clearHero);",
  "  if (btn.start_just_pressed) { gotoScene(Title); }",
  "}",
].join("\n");

describe("isEmptyBlockState（保存形式の判定）", () => {
  it(
    "capture した実形式の state を「空でない」と判定し、空ワークスペースを「空」と判定する",
    () => {
      const filled = capturePartBlockState(loadPlatformerCoinPartBlocks, PART_TOOLBOX);
      expect(isEmptyBlockState(filled.blocks)).toBe(false);
      const empty = capturePartBlockState((ws) => ws.clear(), PART_TOOLBOX);
      expect(isEmptyBlockState(empty.blocks)).toBe(true);
      expect(isEmptyBlockState(undefined)).toBe(true);
      expect(isEmptyBlockState(null)).toBe(true);
    },
    120_000,
  );
});

describe("platformer のブロック種（Phase C）", () => {
  it(
    "全キャラ・全シーンにブロックが埋め込まれ、生成コードが従来コードと一致する",
    () => {
      const p = buildTemplateProjectV3("platformer", { mapperId: 0 });

      for (const id of p.characterOrder) {
        expect(isEmptyBlockState(p.characters[id]!.behaviorBlocks)).toBe(false);
      }
      for (const id of p.sceneOrder) {
        expect(isEmptyBlockState(p.scenes[id]!.logicBlocks)).toBe(false);
      }

      expect(norm(charByName(p, "Hero").legacyCode ?? "")).toBe(
        norm(dslHeroPlatformerMove({ groundY: 180, spriteId: 0 })),
      );
      expect(norm(charByName(p, "Goomba").legacyCode ?? "")).toBe(norm(GOOMBA_CODE));
      expect(norm(charByName(p, "Coin").legacyCode ?? "")).toBe(norm(COIN_CODE));
      expect(norm(charByName(p, "Ground").legacyCode ?? "")).toBe(norm(GROUND_CODE));
      expect(norm(sceneByName(p, "Title").legacyCode ?? "")).toBe(norm(TITLE_CODE));
      expect(norm(sceneByName(p, "Main").legacyCode ?? "")).toBe(norm(mainCode(45)));
      expect(norm(sceneByName(p, "Clear").legacyCode ?? "")).toBe(norm(CLEAR_CODE));
    },
    120_000,
  );

  it(
    "調整（tuning）もブロック生成コードに反映される",
    () => {
      const p = buildTemplateProjectV3("platformer", {
        mapperId: 0,
        tuning: { speed: "fast", jump: "high", hurt: "long" },
      });
      expect(norm(charByName(p, "Hero").legacyCode ?? "")).toBe(
        norm(
          dslHeroPlatformerMove({
            groundY: 180,
            spriteId: 0,
            walkSpeed: 3,
            dashSpeed: 5,
            jumpFrames: 14,
          }),
        ),
      );
      expect(norm(sceneByName(p, "Main").legacyCode ?? "")).toBe(norm(mainCode(75)));
    },
    120_000,
  );

  it(
    "ブロック種入りの platformer が NROM ビルド＆コンパイルできる",
    () => {
      const v3 = buildTemplateProjectV3("platformer", { title: "t", mapperId: 0 });
      const v2 = projectV3ToV2(v3);
      const source = buildProjectSource(v2);
      const assets = buildProjectAssets(v2);
      const { sequences } = buildProjectSequences(v2);
      const backgroundTiles = buildBackgroundTilesFromV3(v3);
      const { rom } = compile(source, { ...assets, sequences, mapperId: 0, backgroundTiles });
      expect(rom.byteLength).toBeGreaterThan(16);
    },
    120_000,
  );
});

const SS_BLOCK_CODE = [
  "field x = 120;",
  "field y = 180;",
  "",
  "behavior move(self) {",
  "  drawSprite(2, self.x, self.y, 0, 1);",
  "}",
].join("\n");

const SS_FLAG_CODE = [
  "field x = 220;",
  "field y = 160;",
  "field hx = 0;",
  "field hy = 0;",
  "",
  "behavior move(self) {",
  "  drawSprite(3, self.x, self.y, 0, 0);",
  "}",
].join("\n");

const SS_TITLE_CODE = [
  "instance titleMario: Mario;",
  "",
  "function init() {",
  "  setPalette(0, 1, 33, 0, 0);",
  "  setSpritePalette(0, 1, 34, 0, 0);",
  "  fillBackground(0);",
  "  titleMario.x = 120;",
  "  titleMario.y = 140;",
  "}",
  "",
  "function update() {",
  "  Mario.move(titleMario);",
  "  if (btn.start_just_pressed) { gotoScene(Main); }",
  "}",
].join("\n");

const SS_MAIN_CODE = [
  "instance mario: Mario;",
  "instance block: Block;",
  "instance flag: Flag;",
  "",
  "function init() {",
  "  setPalette(0, 1, 33, 0, 0);",
  "  setSpritePalette(0, 1, 34, 0, 0);",
  "  setSpritePalette(1, 1, 16, 0, 0);",
  "  fillBackground(1);",
  "  setScroll(0, 0);",
  "  mario.x = 40;",
  "  mario.y = 180;",
  "  playSound(StageBgm);",
  "}",
  "",
  "function update() {",
  "  Mario.move(mario);",
  "  Block.move(block);",
  "  Flag.move(flag);",
  "  setScroll(mario.x, 0);",
  dslHitBox("mario", "flag", 16, ["playSound(Goal);", "gotoScene(Clear);"]),
  "}",
].join("\n");

const SS_CLEAR_CODE = [
  "instance clearMario: Mario;",
  "",
  "function init() {",
  "  setPalette(0, 1, 33, 0, 0);",
  "  setSpritePalette(0, 1, 34, 0, 0);",
  "  fillBackground(0);",
  "  clearMario.x = 120;",
  "  clearMario.y = 120;",
  "}",
  "",
  "function update() {",
  "  Mario.move(clearMario);",
  "  if (btn.start_just_pressed) { gotoScene(Title); }",
  "}",
].join("\n");

describe("side_scroll のブロック種（Phase C）", () => {
  it(
    "全キャラ・全シーンにブロックが埋め込まれ、生成コードが従来コードと一致する",
    () => {
      const p = buildTemplateProjectV3("side_scroll", { mapperId: 0 });

      for (const id of p.characterOrder) {
        expect(isEmptyBlockState(p.characters[id]!.behaviorBlocks)).toBe(false);
      }
      for (const id of p.sceneOrder) {
        expect(isEmptyBlockState(p.scenes[id]!.logicBlocks)).toBe(false);
      }

      expect(norm(charByName(p, "Mario").legacyCode ?? "")).toBe(
        norm(dslHeroPlatformerMove({ groundY: 180, spriteId: 0 })),
      );
      expect(norm(charByName(p, "Block").legacyCode ?? "")).toBe(norm(SS_BLOCK_CODE));
      expect(norm(charByName(p, "Flag").legacyCode ?? "")).toBe(norm(SS_FLAG_CODE));
      expect(norm(sceneByName(p, "Title").legacyCode ?? "")).toBe(norm(SS_TITLE_CODE));
      expect(norm(sceneByName(p, "Main").legacyCode ?? "")).toBe(norm(SS_MAIN_CODE));
      expect(norm(sceneByName(p, "Clear").legacyCode ?? "")).toBe(norm(SS_CLEAR_CODE));
    },
    120_000,
  );

  it(
    "調整（tuning）もブロック生成コードに反映される",
    () => {
      const p = buildTemplateProjectV3("side_scroll", {
        mapperId: 0,
        tuning: { speed: "fast", jump: "high" },
      });
      expect(norm(charByName(p, "Mario").legacyCode ?? "")).toBe(
        norm(
          dslHeroPlatformerMove({
            groundY: 180,
            spriteId: 0,
            walkSpeed: 3,
            dashSpeed: 5,
            jumpFrames: 14,
          }),
        ),
      );
    },
    120_000,
  );

  it(
    "ブロック種入りの side_scroll が NROM ビルド＆コンパイルできる",
    () => {
      const v3 = buildTemplateProjectV3("side_scroll", { title: "t", mapperId: 0 });
      const v2 = projectV3ToV2(v3);
      const source = buildProjectSource(v2);
      const assets = buildProjectAssets(v2);
      const { sequences } = buildProjectSequences(v2);
      const backgroundTiles = buildBackgroundTilesFromV3(v3);
      const { rom } = compile(source, { ...assets, sequences, mapperId: 0, backgroundTiles });
      expect(rom.byteLength).toBeGreaterThan(16);
    },
    120_000,
  );
});

function shipCode(speed: number): string {
  return [
    "field x = 120;",
    "field y = 200;",
    "field hx = 0;",
    "field hy = 0;",
    "field hit = 0;",
    "",
    "behavior move(self) {",
    `  if (btn.left) { self.x -= ${speed}; }`,
    `  if (btn.right) { self.x += ${speed}; }`,
    `  if (btn.up) { self.y -= ${speed}; }`,
    `  if (btn.down) { self.y += ${speed}; }`,
    "  if (self.x < 8) { self.x = 8; }",
    "  if (self.x > 240) { self.x = 240; }",
    "  if (self.y < 16) { self.y = 16; }",
    "  if (self.y > 220) { self.y = 220; }",
    "  drawSprite(0, self.x, self.y, 0, 0);",
    "}",
  ].join("\n");
}

function bulletCode(speed: number): string {
  return [
    "field x = 0;",
    "field y = 0;",
    "field active = 0;",
    "field hx = 0;",
    "field hy = 0;",
    "field hit = 0;",
    "",
    "behavior move(self) {",
    "  if (self.active) {",
    `    self.y -= ${speed};`,
    "    if (self.y < 8) { self.active = 0; }",
    "    drawSprite(1, self.x, self.y, 0, 0);",
    "  }",
    "}",
  ].join("\n");
}

function alienCode(fall: number): string {
  return [
    "field x = 80;",
    "field y = 20;",
    "field goingRight = 1;",
    "field hx = 0;",
    "field hy = 0;",
    "",
    "behavior move(self) {",
    `  self.y += ${fall};`,
    "  if (self.goingRight) { self.x += 1; } else { self.x -= 1; }",
    "  if (self.x > 200) { self.goingRight = 0; }",
    "  if (self.x < 40) { self.goingRight = 1; }",
    "  if (self.y > 220) { self.y = 10; self.x = 80; }",
    "  drawSprite(2, self.x, self.y, 0, 1);",
    "}",
  ].join("\n");
}

const SHMUP_MAIN_CODE = [
  "instance ship: Ship;",
  "instance bullet: Bullet;",
  "instance alien: Alien;",
  "",
  "function init() {",
  "  setPalette(0, 1, 12, 0, 0);",
  "  setSpritePalette(0, 1, 34, 0, 0);",
  "  setSpritePalette(1, 1, 22, 0, 0);",
  "}",
  "",
  "function update() {",
  "  Ship.move(ship);",
  "  if (btn.a_just_pressed) {",
  "    if (bullet.active) { } else {",
  "      bullet.active = 1;",
  "      bullet.x = ship.x;",
  "      bullet.y = ship.y;",
  "      playTone(0, 35, 4);",
  "    }",
  "  }",
  "  Bullet.move(bullet);",
  "  Alien.move(alien);",
  "  if (bullet.active) {",
  dslHitNearX("bullet", "alien", [
    "alien.y = 10;",
    "alien.x = 160;",
    "bullet.active = 0;",
    "playTone(1, 12, 8);",
  ]),
  "  }",
  dslHitNearX("ship", "alien", ["ship.x = 120;", "ship.y = 200;", "alien.y = 20;"]),
  "}",
].join("\n");

describe("shmup のブロック種（Phase C）", () => {
  it(
    "全キャラ・全シーンにブロックが埋め込まれ、生成コードが従来コードと一致する",
    () => {
      const p = buildTemplateProjectV3("shmup", { mapperId: 0 });

      for (const id of p.characterOrder) {
        expect(isEmptyBlockState(p.characters[id]!.behaviorBlocks)).toBe(false);
      }
      for (const id of p.sceneOrder) {
        expect(isEmptyBlockState(p.scenes[id]!.logicBlocks)).toBe(false);
      }

      expect(norm(charByName(p, "Ship").legacyCode ?? "")).toBe(norm(shipCode(2)));
      expect(norm(charByName(p, "Bullet").legacyCode ?? "")).toBe(norm(bulletCode(4)));
      expect(norm(charByName(p, "Alien").legacyCode ?? "")).toBe(norm(alienCode(1)));
      expect(norm(sceneByName(p, "Main").legacyCode ?? "")).toBe(norm(SHMUP_MAIN_CODE));
    },
    120_000,
  );

  it(
    "調整（tuning）もブロック生成コードに反映される",
    () => {
      const p = buildTemplateProjectV3("shmup", {
        mapperId: 0,
        tuning: { speed: "fast", bullet: "fast", enemy: "fast" },
      });
      expect(norm(charByName(p, "Ship").legacyCode ?? "")).toBe(norm(shipCode(3)));
      expect(norm(charByName(p, "Bullet").legacyCode ?? "")).toBe(norm(bulletCode(6)));
      expect(norm(charByName(p, "Alien").legacyCode ?? "")).toBe(norm(alienCode(2)));
    },
    120_000,
  );

  it(
    "ブロック種入りの shmup が NROM ビルド＆コンパイルできる",
    () => {
      const v3 = buildTemplateProjectV3("shmup", { title: "t", mapperId: 0 });
      const v2 = projectV3ToV2(v3);
      const source = buildProjectSource(v2);
      const assets = buildProjectAssets(v2);
      const { sequences } = buildProjectSequences(v2);
      const backgroundTiles = buildBackgroundTilesFromV3(v3);
      const { rom } = compile(source, { ...assets, sequences, mapperId: 0, backgroundTiles });
      expect(rom.byteLength).toBeGreaterThan(16);
    },
    120_000,
  );
});

function pacCode(speed: number): string {
  return [
    "field x = 120;",
    "field y = 120;",
    "field hx = 0;",
    "field hy = 0;",
    "field hit = 0;",
    "",
    "behavior move(self) {",
    `  if (btn.right) { self.x += ${speed}; }`,
    `  if (btn.left) { self.x -= ${speed}; }`,
    `  if (btn.up) { self.y -= ${speed}; }`,
    `  if (btn.down) { self.y += ${speed}; }`,
    "  if (self.x < 24) { self.x = 24; }",
    "  if (self.x > 224) { self.x = 224; }",
    "  if (self.y < 24) { self.y = 24; }",
    "  if (self.y > 200) { self.y = 200; }",
    "  drawSprite(0, self.x, self.y, 0, 0);",
    "}",
  ].join("\n");
}

const GHOST_CODE = [
  "field x = 40;",
  "field y = 40;",
  "field hx = 0;",
  "field hy = 0;",
  "",
  "behavior move(self) {",
  "  drawSprite(1, self.x, self.y, 0, 1);",
  "}",
].join("\n");

const PELLET_CODE = [
  "field x = 200;",
  "field y = 40;",
  "field taken = 0;",
  "field hx = 0;",
  "field hy = 0;",
  "",
  "behavior move(self) {",
  "  if (self.taken) { } else { drawSprite(2, self.x, self.y, 0, 0); }",
  "}",
].join("\n");

function chaseMainCode(ghostSpeed: number): string {
  return [
    "instance pac: Pac;",
    "instance ghost: Ghost;",
    "instance pellet: Pellet;",
    "",
    "function init() {",
    "  setPalette(0, 1, 15, 0, 0);",
    "  setSpritePalette(0, 1, 40, 0, 0);",
    "  setSpritePalette(1, 1, 22, 0, 0);",
    "}",
    "",
    "function update() {",
    "  Pac.move(pac);",
    `  if (ghost.x > pac.x) { ghost.x -= ${ghostSpeed}; } else { ghost.x += ${ghostSpeed}; }`,
    `  if (ghost.y > pac.y) { ghost.y -= ${ghostSpeed}; } else { ghost.y += ${ghostSpeed}; }`,
    "  Ghost.move(ghost);",
    "  Pellet.move(pellet);",
    "  if (pellet.taken) { } else {",
    dslHitNearX("pac", "pellet", ["pellet.taken = 1;", "playTone(0, 24, 4);"]),
    "  }",
    dslHitNearX("pac", "ghost", [
      "pac.x = 120;",
      "pac.y = 120;",
      "ghost.x = 40;",
      "ghost.y = 40;",
      "playTone(1, 8, 12);",
    ]),
    "}",
  ].join("\n");
}

describe("chase のブロック種（Phase C）", () => {
  it(
    "全キャラ・全シーンにブロックが埋め込まれ、生成コードが従来コードと一致する",
    () => {
      const p = buildTemplateProjectV3("chase", { mapperId: 0 });

      for (const id of p.characterOrder) {
        expect(isEmptyBlockState(p.characters[id]!.behaviorBlocks)).toBe(false);
      }
      for (const id of p.sceneOrder) {
        expect(isEmptyBlockState(p.scenes[id]!.logicBlocks)).toBe(false);
      }

      expect(norm(charByName(p, "Pac").legacyCode ?? "")).toBe(norm(pacCode(2)));
      expect(norm(charByName(p, "Ghost").legacyCode ?? "")).toBe(norm(GHOST_CODE));
      expect(norm(charByName(p, "Pellet").legacyCode ?? "")).toBe(norm(PELLET_CODE));
      expect(norm(sceneByName(p, "Main").legacyCode ?? "")).toBe(norm(chaseMainCode(1)));
    },
    120_000,
  );

  it(
    "調整（tuning）もブロック生成コードに反映される",
    () => {
      const p = buildTemplateProjectV3("chase", {
        mapperId: 0,
        tuning: { speed: "fast", ghost: "fast" },
      });
      expect(norm(charByName(p, "Pac").legacyCode ?? "")).toBe(norm(pacCode(3)));
      expect(norm(sceneByName(p, "Main").legacyCode ?? "")).toBe(norm(chaseMainCode(2)));
    },
    120_000,
  );

  it(
    "ブロック種入りの chase が NROM ビルド＆コンパイルできる",
    () => {
      const v3 = buildTemplateProjectV3("chase", { title: "t", mapperId: 0 });
      const v2 = projectV3ToV2(v3);
      const source = buildProjectSource(v2);
      const assets = buildProjectAssets(v2);
      const { sequences } = buildProjectSequences(v2);
      const backgroundTiles = buildBackgroundTilesFromV3(v3);
      const { rom } = compile(source, { ...assets, sequences, mapperId: 0, backgroundTiles });
      expect(rom.byteLength).toBeGreaterThan(16);
    },
    120_000,
  );
});

function rpgHeroCode(cool: number): string {
  return [
    "field x = 64;",
    "field y = 64;",
    "field cool = 0;",
    "field hx = 0;",
    "field hy = 0;",
    "field hit = 0;",
    "",
    "behavior move(self) {",
    "  if (self.cool > 0) { self.cool -= 1; } else {",
    `    if (btn.right) { self.x += 8; self.cool = ${cool}; }`,
    `    if (btn.left) { self.x -= 8; self.cool = ${cool}; }`,
    `    if (btn.up) { self.y -= 8; self.cool = ${cool}; }`,
    `    if (btn.down) { self.y += 8; self.cool = ${cool}; }`,
    "  }",
    "  if (self.x < 16) { self.x = 16; }",
    "  if (self.x > 232) { self.x = 232; }",
    "  if (self.y < 16) { self.y = 16; }",
    "  if (self.y > 200) { self.y = 200; }",
    "  drawSprite(0, self.x, self.y, 0, 0);",
    "}",
  ].join("\n");
}

const NPC_CODE = [
  "field x = 160;",
  "field y = 96;",
  "field talk = 0;",
  "field hx = 0;",
  "field hy = 0;",
  "",
  "behavior move(self) {",
  "  drawSprite(1, self.x, self.y, 0, 1);",
  "}",
].join("\n");

const RPG_MAIN_CODE = [
  "instance hero: Hero;",
  "instance npc: Npc;",
  "",
  "function init() {",
  "  setPalette(0, 1, 17, 0, 0);",
  "  setSpritePalette(0, 1, 34, 0, 0);",
  "  setSpritePalette(1, 1, 39, 0, 0);",
  "}",
  "",
  "function update() {",
  "  Hero.move(hero);",
  "  Npc.move(npc);",
  "  npc.talk = 0;",
  dslHitNearX("hero", "npc", ["npc.talk = 1;", "playTone(0, 32, 10);"]),
  "}",
].join("\n");

describe("rpg のブロック種（Phase C）", () => {
  it(
    "全キャラ・全シーンにブロックが埋め込まれ、生成コードが従来コードと一致する",
    () => {
      const p = buildTemplateProjectV3("rpg", { mapperId: 0 });

      for (const id of p.characterOrder) {
        expect(isEmptyBlockState(p.characters[id]!.behaviorBlocks)).toBe(false);
      }
      for (const id of p.sceneOrder) {
        expect(isEmptyBlockState(p.scenes[id]!.logicBlocks)).toBe(false);
      }

      expect(norm(charByName(p, "Hero").legacyCode ?? "")).toBe(norm(rpgHeroCode(8)));
      expect(norm(charByName(p, "Npc").legacyCode ?? "")).toBe(norm(NPC_CODE));
      expect(norm(sceneByName(p, "Main").legacyCode ?? "")).toBe(norm(RPG_MAIN_CODE));
    },
    120_000,
  );

  it(
    "調整（tuning）もブロック生成コードに反映される",
    () => {
      const p = buildTemplateProjectV3("rpg", {
        mapperId: 0,
        tuning: { pace: "fast" },
      });
      expect(norm(charByName(p, "Hero").legacyCode ?? "")).toBe(norm(rpgHeroCode(4)));
    },
    120_000,
  );

  it(
    "ブロック種入りの rpg が NROM ビルド＆コンパイルできる",
    () => {
      const v3 = buildTemplateProjectV3("rpg", { title: "t", mapperId: 0 });
      const v2 = projectV3ToV2(v3);
      const source = buildProjectSource(v2);
      const assets = buildProjectAssets(v2);
      const { sequences } = buildProjectSequences(v2);
      const backgroundTiles = buildBackgroundTilesFromV3(v3);
      const { rom } = compile(source, { ...assets, sequences, mapperId: 0, backgroundTiles });
      expect(rom.byteLength).toBeGreaterThan(16);
    },
    120_000,
  );
});

function fighter1Code(hp: number): string {
  return [
    "field x = 60;",
    "field y = 180;",
    `field hp = ${hp};`,
    "field punch = 0;",
    "field hx = 0;",
    "field hy = 0;",
    "field hit = 0;",
    "",
    "behavior move(self) {",
    "  if (btn.right) { self.x += 2; }",
    "  if (btn.left) { self.x -= 2; }",
    "  if (btn.a_just_pressed) { self.punch = 8; playTone(0, 20, 4); }",
    "  if (self.punch > 0) { self.punch -= 1; }",
    "  if (self.x < 16) { self.x = 16; }",
    "  if (self.x > 200) { self.x = 200; }",
    "  drawSprite(0, self.x, self.y, 0, 0);",
    "}",
  ].join("\n");
}

function fighter2Code(hp: number): string {
  return [
    "field x = 180;",
    "field y = 180;",
    `field hp = ${hp};`,
    "field punch = 0;",
    "field cool = 0;",
    "field hx = 0;",
    "field hy = 0;",
    "field hit = 0;",
    "",
    "behavior move(self) {",
    "  if (self.cool > 0) { self.cool -= 1; }",
    "  if (self.punch > 0) { self.punch -= 1; }",
    "  drawSprite(1, self.x, self.y, 0, 1);",
    "}",
  ].join("\n");
}

function fighterMainCode(hp: number): string {
  return [
    "instance p1: Fighter1;",
    "instance p2: Fighter2;",
    "",
    "function init() {",
    "  setPalette(0, 1, 33, 0, 0);",
    "  setSpritePalette(0, 1, 34, 0, 0);",
    "  setSpritePalette(1, 1, 22, 0, 0);",
    "}",
    "",
    "function update() {",
    "  Fighter1.move(p1);",
    "  if (p2.x > p1.x) { p2.x -= 1; } else { p2.x += 1; }",
    "  if (p2.cool) { } else {",
    "    p1.hx = p1.x;",
    "    p1.hx += 20;",
    "    p2.hx = p2.x;",
    "    p2.hx += 20;",
    "    if (p2.x > p1.x) {",
    "      if (p2.x < p1.hx) { p2.punch = 8; p2.cool = 40; }",
    "    } else {",
    "      if (p1.x < p2.hx) { p2.punch = 8; p2.cool = 40; }",
    "    }",
    "  }",
    "  Fighter2.move(p2);",
    "  if (p1.punch > 0) {",
    dslHitNearX("p1", "p2", ["p2.hp -= 1;", "p1.punch = 0;", "playTone(1, 10, 6);"]),
    "  }",
    "  if (p2.punch > 0) {",
    dslHitNearX("p2", "p1", ["p1.hp -= 1;", "p2.punch = 0;", "playTone(1, 10, 6);"]),
    "  }",
    `  if (p1.hp < 1) { p1.x = 60; p1.hp = ${hp}; p2.x = 180; p2.hp = ${hp}; }`,
    `  if (p2.hp < 1) { p1.x = 60; p1.hp = ${hp}; p2.x = 180; p2.hp = ${hp}; }`,
    "}",
  ].join("\n");
}

describe("fighter のブロック種（Phase C）", () => {
  it(
    "全キャラ・全シーンにブロックが埋め込まれ、生成コードが従来コードと一致する",
    () => {
      const p = buildTemplateProjectV3("fighter", { mapperId: 0 });

      for (const id of p.characterOrder) {
        expect(isEmptyBlockState(p.characters[id]!.behaviorBlocks)).toBe(false);
      }
      for (const id of p.sceneOrder) {
        expect(isEmptyBlockState(p.scenes[id]!.logicBlocks)).toBe(false);
      }

      expect(norm(charByName(p, "Fighter1").legacyCode ?? "")).toBe(norm(fighter1Code(5)));
      expect(norm(charByName(p, "Fighter2").legacyCode ?? "")).toBe(norm(fighter2Code(5)));
      expect(norm(sceneByName(p, "Main").legacyCode ?? "")).toBe(norm(fighterMainCode(5)));
    },
    120_000,
  );

  it(
    "調整（tuning）もブロック生成コードに反映される",
    () => {
      const p = buildTemplateProjectV3("fighter", {
        mapperId: 0,
        tuning: { hp: "high" },
      });
      expect(norm(charByName(p, "Fighter1").legacyCode ?? "")).toBe(norm(fighter1Code(8)));
      expect(norm(charByName(p, "Fighter2").legacyCode ?? "")).toBe(norm(fighter2Code(8)));
      expect(norm(sceneByName(p, "Main").legacyCode ?? "")).toBe(norm(fighterMainCode(8)));
    },
    120_000,
  );

  it(
    "ブロック種入りの fighter が NROM ビルド＆コンパイルできる",
    () => {
      const v3 = buildTemplateProjectV3("fighter", { title: "t", mapperId: 0 });
      const v2 = projectV3ToV2(v3);
      const source = buildProjectSource(v2);
      const assets = buildProjectAssets(v2);
      const { sequences } = buildProjectSequences(v2);
      const backgroundTiles = buildBackgroundTilesFromV3(v3);
      const { rom } = compile(source, { ...assets, sequences, mapperId: 0, backgroundTiles });
      expect(rom.byteLength).toBeGreaterThan(16);
    },
    120_000,
  );
});
