import { settleGameLine, settleProp } from './settle';
import { describe, expect, it } from 'vitest';

const game = {
  homeTeam: 'Dallas Cowboys',
  awayTeam: 'Tampa Bay Buccaneers',
  homeScore: 27,
  awayScore: 20,
};

describe('settleGameLine', () => {
  it('settles moneylines, spreads and totals from the score', () => {
    expect(
      settleGameLine(
        { market: 'h2h', selection: 'Dallas Cowboys', point: null },
        game,
      ),
    ).toBe('WON');
    expect(
      settleGameLine(
        { market: 'spreads', selection: 'Dallas Cowboys', point: -8.5 },
        game,
      ),
    ).toBe('LOST');
    expect(
      settleGameLine(
        { market: 'spreads', selection: 'Tampa Bay Buccaneers', point: 7 },
        game,
      ),
    ).toBe('PUSH');
    expect(
      settleGameLine(
        { market: 'totals', selection: 'Under', point: 47.5 },
        game,
      ),
    ).toBe('WON');
  });

  it('pushes a moneyline on a tie', () => {
    expect(
      settleGameLine(
        { market: 'h2h', selection: 'Dallas Cowboys', point: null },
        { ...game, awayScore: 27 },
      ),
    ).toBe('PUSH');
  });
});

describe('settleProp', () => {
  it('settles overs and unders on the stat, pushing on the number', () => {
    const line = { market: 'player_receptions', point: 5 } as const;
    expect(settleProp({ ...line, selection: 'Over' }, { rec: 6 })).toBe('WON');
    expect(settleProp({ ...line, selection: 'Under' }, { rec: 6 })).toBe(
      'LOST',
    );
    expect(settleProp({ ...line, selection: 'Over' }, { rec: 5 })).toBe('PUSH');
  });

  it('adds rushing and receiving yards for the combined market', () => {
    expect(
      settleProp(
        { market: 'player_rush_reception_yds', selection: 'Over', point: 93.5 },
        { rush_yd: 60, rec_yd: 34 },
      ),
    ).toBe('WON');
  });

  it('counts any touchdown the player scores, but not one he throws', () => {
    const anytime = {
      market: 'player_anytime_td',
      selection: 'Yes',
      point: null,
    } as const;
    expect(settleProp(anytime, { rec_td: 1 })).toBe('WON');
    expect(settleProp(anytime, { pass_td: 3 })).toBe('LOST');
    expect(
      settleProp(
        { market: 'player_tds_over', selection: 'Over', point: 1.5 },
        { rush_td: 1, kick_ret_td: 1 },
      ),
    ).toBe('WON');
  });

  // Real Sleeper rows from the 2025 postseason.
  it('counts return and defensive touchdowns, which Sleeper files apart', () => {
    const anytime = {
      market: 'player_anytime_td',
      selection: 'Yes',
      point: null,
    } as const;
    // Rashid Shaheed's kick return in the Divisional round.
    const shaheed = { rush_yd: 27, anytime_tds: 1, first_td: 1, st_td: 1 };
    expect(settleProp(anytime, shaheed)).toBe('WON');
    // A defender's score in the Wild Card round.
    expect(settleProp(anytime, { anytime_tds: 1, idp_def_td: 1 })).toBe('WON');
    // The same, from an older row without Sleeper's own count.
    expect(settleProp(anytime, { st_td: 1 })).toBe('WON');
    expect(settleProp(anytime, { idp_def_td: 1 })).toBe('WON');
  });

  it('counts a D/ST’s defensive and return touchdowns', () => {
    const anytime = {
      market: 'player_anytime_td',
      selection: 'Yes',
      point: null,
    } as const;
    // New England's defence scored; Seattle's special teams returned a kick.
    expect(settleProp(anytime, { def_td: 1, td: 4 } as never)).toBe('WON');
    expect(settleProp(anytime, { def_st_td: 1, td: 5 } as never)).toBe('WON');
    expect(settleProp(anytime, { td: 3 } as never)).toBe('LOST');
  });

  describe('when special teams score and the defence does not', () => {
    const anytime = {
      market: 'player_anytime_td',
      selection: 'Yes',
      point: null,
    } as const;
    const first = {
      market: 'player_1st_td',
      selection: 'Yes',
      point: null,
    } as const;
    // A punt return opens the scoring; a receiver scores later; the defence
    // never does.
    const returner = { gp: 1, punt_ret_td: 1, first_td: 1 };
    const receiver = { gp: 1, rec_td: 1, rec_yd: 64 };
    const returnersDst = { def_st_td: 1, def_td: 0 };
    const otherDst = { def_td: 0, def_st_td: 0 };

    it('pays the returner as first and anytime scorer', () => {
      expect(settleProp(first, returner)).toBe('WON');
      expect(settleProp(anytime, returner)).toBe('WON');
    });

    it('pays the later scorer anytime but not first', () => {
      expect(settleProp(anytime, receiver)).toBe('WON');
      expect(settleProp(first, receiver)).toBe('LOST');
    });

    it('pays the D/ST whose special teams scored, with no defensive score', () => {
      expect(settleProp(anytime, returnersDst)).toBe('WON');
    });

    it('does not pay a D/ST whose unit did not score', () => {
      expect(settleProp(anytime, otherDst)).toBe('LOST');
    });

    it('pays a kick return the same as a punt return', () => {
      expect(settleProp(anytime, { gp: 1, kick_ret_td: 1 })).toBe('WON');
      expect(settleProp(first, { gp: 1, kick_ret_td: 1, first_td: 1 })).toBe(
        'WON',
      );
    });
  });

  it('voids a leg on a player who did not play', () => {
    expect(
      settleProp(
        { market: 'player_pass_yds', selection: 'Over', point: 265.5 },
        undefined,
      ),
    ).toBe('VOID');
  });

  it('voids a leg on a player listed for the game who never took the field', () => {
    // Sleeper sends a row for him, as for Tucker Kraft in the 2025 Wild Card.
    const line = { market: 'player_reception_yds', point: 40.5 } as const;
    const listed = { gms_active: 1 };
    expect(settleProp({ ...line, selection: 'Over' }, listed)).toBe('VOID');
    expect(settleProp({ ...line, selection: 'Under' }, listed)).toBe('VOID');
    // One who played and caught nothing loses his over.
    expect(
      settleProp({ ...line, selection: 'Over' }, { gms_active: 1, gp: 1 }),
    ).toBe('LOST');
  });

  it('settles the first scorer from Sleeper’s first_td', () => {
    const firstTd = {
      market: 'player_1st_td',
      selection: 'Yes',
      point: null,
    } as const;
    expect(settleProp(firstTd, { rush_td: 1, first_td: 1 })).toBe('WON');
    // Scoring later in the game is not scoring first.
    expect(settleProp(firstTd, { rush_td: 2 })).toBe('LOST');
  });

  it('settles a defender’s sacks, where a half sack on a half line pushes', () => {
    const sacks = (point: number) =>
      ({ market: 'player_sacks', selection: 'Over', point } as const);
    expect(settleProp(sacks(0.5), { idp_sack: 1.5 })).toBe('WON');
    expect(settleProp(sacks(0.5), { idp_sack: 0.5 })).toBe('PUSH');
    expect(settleProp(sacks(0.5), { idp_tkl: 4 } as never)).toBe('LOST');
  });
});
