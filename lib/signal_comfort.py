"""Comfort at a signalized crossing: the HCM 2010 pedestrian score for walking across one street at a signal, graded
on the HCM's own A to F cutoffs, with a seniors' walk-time term, and the share comfortable riding straight through
one, from the HCM bicycle score (5). Standard library only.

We score a signal from its lanes, its traffic and its speed, because a signal doesn't make a wide, busy street
comfortable to cross. Older walkers who can't finish in the walk and clearance time count as not comfortable.

Bryan's rulings (docs/decisions/street-safety.md in sf-works, 2026-11-30): "Crossing at signals is not fully
comfortable. Please look for a better model and see what you find", then "Find a better model". Earlier: "the traffic
and speed at signals means there's risk of people making bad turns or running red lights ... which adds to stress",
and "Walking stress also happens at signalized crossings, especially when the signal is short compared to width of
street (for seniors) and from level of traffic". Jensen 2012's signalized model is not used: its traffic term raises
the share as traffic grows. The method is the one research/notes/street-safety-2026-11/
2026-11-30-signal-crossing-prior-work.md (in sf-works) recommends.

1. THE HCM SCORE. Petritsch et al. (2005), carried into HCM 2010 Chapter 18, p. 18-69, as printed in Huff and
   Liggett, "The Highway Capacity Manual's Method for Calculating Bicycle and Pedestrian Levels of Service: the
   Ultimate White Paper" (UCLA Lewis Center, 2014), pp. 14-15,
   https://www.lewis.ucla.edu/wp-content/uploads/sites/2/2014/09/HCM-BICYCLE-AND-PEDESTRIAN-LEVEL-OF-SERVICE-THE-ULTIMATE-WHITE-PAPER.pdf
   [primary — read 2026-11-30]:

       Ip,int = 0.5997 + Fw + Fv + Fs + Fdelay
       Fw     = 0.681 (Nd)^0.514
       Fv     = 0.00569 ((vrtor + vlt,perm) / 4) − Nrtci,d (0.0027 n15,mj − 0.1946)
       Fs     = 0.00013 n15,mj S85,mj
       Fdelay = 0.0401 ln(dp,d)
       n15,mj = (0.25 / Nd) Σ vi   (vehicles per lane per 15 minutes over the movements crossing the crosswalk)
       dp,d   = (C − gwalk,mi)^2 / (2C)

   Nd is lanes crossed. vrtor and vlt,perm are right turns on red and permissive lefts across the crosswalk, vehicles
   an hour. S85,mj is the crossed street's 85th percentile speed, mph. C and gwalk,mi are the cycle length and
   effective walk time, seconds.
   Every coefficient matches the open reference code, Fournier, complete-streets-los, R/pedestrians.R, ped.I_int()
   (https://rdrr.io/github/nick-fournier/complete-streets-los/src/R/pedestrians.R and the GitHub raw file,
   [primary — read 2026-11-30]), term for term. The grades are A to F at 2.00, 2.75, 3.50, 4.25 and 5.00 (Huff and
   Liggett Table 2, p. 10, from HCM 2010 Exhibit 17-4, the bands they apply to every score of the method). WE DROP
   the channelization island term (Nrtci,d = 0 everywhere): Huff and Liggett show it makes more traffic improve the
   grade above 72 vehicles per lane per 15 minutes (p. 16), and SF's held data doesn't map right-turn islands anyway.

   SF inputs for one crossing of street g at a signal, walking along street j:
     Nd     the crossed street's drive lanes on the widest arm at the corner, a divided street's two carriageways
            added together (street_arms()).
     Σ vi   the crossed street's two-way peak hour vehicles on its busiest arm. The traffic layer gives each
            carriageway of a divided street the pair's two-way total, so a pair counts once, and a carriageway
            met without its partner carries half (one direction). A street with no figure takes its class's
            median vehicles per lane times its lanes (class_vph()). Turns into the crossed street from
            street j aren't added [inference — mine]. n15,mj is capped at N15_CAP, 225 vehicles per lane per 15
            minutes (900 an hour, about what a signal lane passes on half the green), since a higher figure is a lane
            count or volume mismatch [inference — mine].
     S85    the crossed blocks' mean of SFMTA's measured 85th percentile speed (calm-inputs.json speed, v85) where
            counted, else the posted limit times the median ratio of v85 to limit over counted blocks of the same
            kind (residential or main street), a Slow Street's limit taken as comfort.SLOW_MPH.
     vrtor + vlt,perm  no turn counts or turn phasing are in SF's open data (prior-work notes, "Searched with nothing
            found"), so both are estimated: right turns on red = half the crossed street's peak volume (one
            approach) x TURN_SHARE x ROR_SHARE, permissive lefts = half street j's peak volume x TURN_SHARE, every
            left taken as permissive. TURN_SHARE = 10% is HCM's default turn percentage [model knowledge — verify].
            ROR_SHARE = half the right turners turning on red is our assumption [inference — mine]. At a signal
            whose cnn carries an in-service no-turn-on-red sign (DataSF m48z-6ji4, sign_code R13A* or R10-11A*,
            left-on-red-only legends left out; tools/travel/crossing-markings.py, ntor_signal_nodes) right turns on
            red are none. We treat the sign as covering every approach at all hours: the inventory places each sign
            at the intersection's cnn, and its corner_side_facing ("SOUTH EAST CORNER, EASTBOUND TRAFFIC") and a few
            legends ("7AM-7PM EVERYDAY") would allow an approach and hours rule we haven't built [inference — mine].
     dp,d   the walker's mean wait from lib/corner_waits.py, the rule the convenience map times walks with
            (walker_wait_s(): the same corner_waits.Corners object tools/travel/convenience-map.py's
            crossing_delays() reads), so both maps give the same wait at the same corner. SF timing cards are by
            records request only, so C is the mean of Bryan's six timed crossings (65.7 s), each phase is SFMTA's
            minimum for the street crossed, and a walker starts only in the WALK interval, at least 4 s ("WALK
            interval / 4 second minimum", SFMTA, https://www.sfmta.com/media/13312/download [primary — read
            2026-12-08]), gwalk the WALK interval plus 4 s (the HCM's effective walk time [model knowledge —
            verify]); corner_waits.py's docstring has each source. The form (C − gwalk)^2 / 2C is the HCM's own. The
            CPBS cells of the bicycle fit (5) take the same rule for a street of the cell's lanes x 11 ft + 16 ft crossed at a
            corner with a two-lane, 38 ft street (street_wait_s()). Huff and Liggett p. 21: delay from 10 to 90 s
            moves the score by under an eighth of a grade.

2. THE GRADE. The score is graded on the HCM 2010 cutoffs (GRADES: A up to 2.00, B to 2.75, C to 3.50, D to 4.25, E
   to 5.00, F above; Huff and Liggett Table 2, p. 10). A score exactly on a cutoff takes the better grade. No share
   comfortable is computed for walking: the HCM publishes a mean rating, not the spread of ratings around it.

3. SENIORS' WALK TIME [inference — mine]. A walker who starts at the walk can't finish when their speed is under
   W / T, T the time from the start of WALK to the end of the flashing don't walk (walk_time_s()):
     timed     where Bryan timed the crossing (data/field-checks/signal-timings-2026-12-08.json: six crossings at
               three signals, 23 to 40 s, single observations, 2026-12-08), his timing. A crossing matches by the
               crossed street's name and another street's name at the corner (field_walk_s()).
     elsewhere the median of those six timings, FIELD_MEDIAN_S = 32 s, in place of SFMTA's minimum: every timed
               crossing ran longer than the minimum for its width (by 2 to 20 s, the file's model_s against
               observed_s), so the minimum overstates who can't finish. It never goes under SFMTA's minimum for the
               width, a WALK interval of at least 4 s and clearance at 3.0 ft/s, the total at least W / 2.5 ft/s
               (corner_waits.crossing_s(), SFMTA, https://www.sfmta.com/media/13312/download [primary — read
               2026-12-08]), which is the longer only across a street over 80 ft. Six crossings at three signals are
               a thin sample; SF's signal timing cards would replace it, and they are by records request only.
   The wait for the walk (1, dp,d) still takes corner_waits.py's phases, built on SFMTA's minimums; only this term
   reads the timings.
   Older walkers' speeds are normal, fitted per sex to Asher et al., Age and Ageing (2012), as a ScienceDaily press
   release reports it (the paper wasn't opened): mean 0.9 m/s for men and 0.8 m/s for women aged 65 and over, and 76%
   of men and 85% of women under 1.2 m/s (https://www.sciencedaily.com/releases/2012/06/120614082712.htm [secondary —
   verify]), mixed by SF's 65+ men and women (Census 2020 DHC P12, San Francisco County: 65,137 men and 76,962 women
   of 873,965 residents, https://data.census.gov/table?id=DECENNIALDHC2020.P12&g=050XX00US06075 [primary — queried
   2026-11-30]).
   W is the crossed street's curb-to-curb width on its widest arm, a divided street's two carriageways added
   (data/extract/curb-widths, right of way less sidewalks), else calm.py's lanes x 11 ft + 16 ft where the figure is
   missing or under 10 ft a lane. On a divided street the 16 ft parking allowance counts once per carriageway whose
   own parking census shows a parking lane (comfort.walk_inputs() park_lane_m, Jensen's 3 or more spaces per 100 m of
   its curb), and once for the whole arm where none does (arm_figures()).
   HOW IT COMBINES: the 65+ walkers who can't finish count as rating the crossing F, at the HCM's own F threshold,
   5.00 (F_SCORE; Huff and Liggett Table 2, p. 10: F above 5.00), so the score moves towards 5.00 by their share:
   senior_pts = local 65+ share x share of 65+ who can't finish x max(0, F_SCORE − score). The HCM models are
   regressions on the grades raters gave, turned into numbers (Huff and Liggett, pp. 7 and 59), and 5.00 is the
   lowest score the F band holds, so this is the smallest weight an F rating can carry [inference — mine: Huff and
   Liggett don't print the numbering].
   THE LOCAL 65+ SHARE is of residents, not of the people walking across the street: we hold no count of walkers by
   age, so the share of people living within a 5-minute walk stands in for it (Bryan, 2026-12-09, thread
   mn6yfqexku0i: "Can we use senior share within some radius as the most likely walkers"). For a signal at corner p
   it is the 65+ share of residents of the 2020 census blocks whose internal point lies within SENIOR_RADIUS_FT,
   1,320 ft (a quarter mile) in a straight line, each block weighted by its residents (DataSF p2fw-hsrv,
   data/extract/census-blocks/2020.json) and carrying its block group's 65+ share (Census 2020 DHC P12 by block group,
   data/extract/census-dhc/p12-blockgroups.json, tools/travel/census-seniors.py; its 681 block groups add to the
   county's 873,965 residents and 142,099 aged 65+). That is the population-weighted overlap of block groups with
   the circle, at block resolution: simpler than clipping block group outlines and closer than block group
   centroids, which in SF sit about a quarter mile apart. Block groups, not blocks, give the share because the DHC's
   privacy noise is large on a block's age counts and small on a block group's [model knowledge — verify]. Where no
   block in the radius has residents (parks, the waterfront, some of downtown), or the network carries no corner
   points (a test network), the share is SF's citywide one, SENIOR_SHARE, 16.3% (Census 2020 DHC P12, San Francisco
   County, above); local_senior_share() says which. Langlois et al. (1997) found 11% of New Haven residents 72 and older reported difficulty crossing, the slowest
   walkers nearly three times as often (https://pmc.ncbi.nlm.nih.gov/articles/PMC1381010 [primary — read
   2026-11-30]); our speeds put 13% of SF's 65+ residents too slow for a 40 ft street in 32 s, about the same. Asher's
   test was a short walk from standing, slower than a crossing pace [model knowledge — verify], so the term is if
   anything an upper bound.

4. LEFT OUT. Drivers running red lights: no study found ties it to comfort (prior-work notes), so it has no term.

5. BIKING STRAIGHT THROUGH A SIGNAL. Bryan asked why signals had no biking score: busy, fast signals add stress.
   We use the HCM 2010 bicycle score at a signalized intersection (Landis et al. 2003, carried into HCM 2010), as
   printed in Huff and Liggett 2014, Table 9 p. 40 and p. 41 [primary — read 2026-11-30]:

       Ib,int = 4.1324 + Fw + Fv
       Fw     = 0.0153 Wcd − 0.2144 Wt
       Fv     = 0.0066 (vlt + vth + vrt) / (4 Nth)
       Wt     = Wol + Wbl + Ipk W*os

   Wcd is the cross street's curb-to-curb width, Wol and Wbl the outside lane and bike lane, W*os the shoulder,
   counted only where no parking is taken (Ipk = 1 then, else 0), and the volume term is vehicles per through lane
   per 15 minutes on the approach the rider arrives on. Fournier's bike.I_int()
   (https://raw.githubusercontent.com/nick-fournier/complete-streets-los/master/R/bicycles.R [primary — read
   2026-11-30]) has the same four coefficients but adds a speed and a delay term Huff and Liggett don't print; we
   follow Huff and Liggett. HCM 7th edition's Chapter 19 version wasn't opened [unretrieved — verify].
   WHY THIS ONE: it's fitted to about a thousand riders' ratings of real signals and rises with the traffic on the
   street ridden and the width of the street crossed. Jensen 2012's signalized bicycle model has no traffic term
   at all, and FHWA's Bike ISI (FHWA-HRT-06-125, Table 16) reads speed only as a posted 35 mph or more, which few SF
   signals have, on an expert safety rating rather than comfort. No model we found has a continuous speed term at a
   signal; a fast street's speed reaches a trip through its blocks' scores.
   SF inputs: Wcd as the walking score's width (arm_figures(): the widest arm, a divided street's carriageways
   added). Wol = OUTSIDE_LANE_FT, Wbl = BIKE_LANE_FT where the approach has a bike lane of any kind, weighted by the
   share of its directions that do (comfort.facilities()). W*os = 0, taking SF's curb parking as occupied. The
   approach's two-way peak volume (class_vph() where it has no figure) on its drive lanes, both directions (a divided
   street's pair counted once), gives
   the same per-lane flow as one direction on its own lanes. Turns aren't split out: they're in the approach flow.
   SCORE TO SHARE [inference — mine]: share comfortable = logistic(A − B x score), a cumulative logit, the form
   Jensen's models take. B is Jensen's bicycle crossing model's cut-point spacing, 1.40 a level
   (comfort.XBIKE_ALPHA), reading one HCM point as one rating level. A is set from CPBS's national video survey, the
   one US source with a share comfortable at a rated crossing: at its baseline crossing C.L14, rated PLTS 2, 66% chose
   stress level 1 or 2 (Schneider, Swift, Sanders et al., CPBS PLTS Application and Validation (2025), Table 6, p.
   35, https://rosap.ntl.bts.gov/view/dot/93236 [primary — read 2026-11-30]). PLTS 2 is placed on the HCM scale by
   scoring every no-treatment signal cell of CPBS's crossing table (Swift, Schneider, Nelson 2024, Tables 8 to 10, pp.
   22-23, https://rosap.ntl.bts.gov/view/dot/77204 [primary — read 2026-11-30]) with the HCM walking score on the
   inputs in CPBS_* and fitting a line of score on level: its level 2 sits at 2.18 (plts2_score()). bike_fit_band()
   refits with Jensen's walking crossing spacing, a grade as a level, and the anchor at the lowest and highest PLTS 2
   cell. No map reads this score: the Comfort Map has no biking corner score (Bryan, 2026-12-08).

6. WALKING ACROSS AN ALL-WAY STOP. Bryan, 2026-12-04 (docs/decisions/street-safety.md in sf-works): "Stop signs should
   be closer to controlled crossings." So walking across an all-way stop takes this module's walking score, as if the
   corner were a signal on the same street: the crossed street's lanes, traffic, 85th percentile speed and width, as
   in 1 (score(net, j, p, g, all_way=True), called by lib/walk_comfort.py, which grades it on the HCM cutoffs like
   every other crossing, 7). Two inputs exist only at a signal and take their neutral values: the walker's wait for the walk (dp,d) is 0, so Fdelay is 0, since a stop
   sign has no cycle (the crossing still carries corner_waits' wait as wait_s, 5 s where the crossed street is busy,
   the wait the convenience map charges there, but it doesn't enter the score); and the seniors' term (3) is off, since there is no walk and clearance time to finish in. Right
   turns and permissive lefts keep the estimate in 1 (TURN_SHARE, ROR_SHARE), read at a stop sign as the cars turning
   across the crosswalk after their stop [inference — mine]. A fix state's no-turn-on-red, protected left and
   exclusive pedestrian phase are signal treatments and don't apply. The HCM score has no marking term, so a marked
   and an unmarked all-way crossing score the same.

7. WALKING ACROSS A STREET WITH NO SIGNAL OR ALL-WAY STOP. Bryan, 2026-12-09 (docs/decisions/street-safety.md in
   sf-works, "Walking grades comparable across control types"): "We want values comparable across control types". So
   every crossing takes this module's HCM score on the HCM cutoffs (2), and a crossing of a street whose cars face no
   signal and no stop sign (the free street at a two-way stop among them) is scored as in 1 with its delay term,
   Fdelay, on the HCM's own pedestrian delay at a crossing with no signal (score(net, j, p, g, gap=True)). Crossing
   the stopped street at a two-way stop is scored as at an all-way stop (6): its cars stop, so there is no gap to
   wait for (lib/walk_comfort.py, "side_stop"). That is the wait for a
   gap in traffic long enough to cross:

       tc = L / Sp + ts                          (critical headway, s)
       dp = (1 / v) (e^(v tc) − v tc − 1)        (mean pedestrian delay, s)

   L is the crossing length, ft, here the crossed street's curb-to-curb width as in 1 (arm_figures()); Sp the walking
   speed, 3.5 ft/s; ts the start-up and end clearance time, 3 s; v the crossed street's two-way vehicles a second, the
   same volume as Fs in 1 (the street's figure for the time of day, else its class's median per lane times its lanes).
   Both equations and both values are in Fitzpatrick et al., NCHRP Report 562 (2006), Appendix A, Table A-2, pp.
   68-69, which takes them from the 2000 HCM's Equations 18-17 and 18-21 ("tc = (L/Sp) + ts"; "dp = 1/v (e^vtc − vtc
   − 1)"; "3.5 ft/s (1.1 m/s) for the general population"; ts "A value of 3 s is suggested in the Highway Capacity
   Manual"; https://onlinepubs.trb.org/onlinepubs/nchrp/nchrp_rpt_562.pdf via
   https://web.archive.org/web/20220627170143id_/https://onlinepubs.trb.org/onlinepubs/nchrp/nchrp_rpt_562.pdf
   [primary — read 2026-12-09]). HCM 2010 carries the same method in Chapter 19 (TWSC pedestrian delay, pp. 19-31 to
   19-36, as Huff and Liggett, Table 8, pp. 35-36, list its terms: "tc = L/Sp + ts", the platoon size Np, Pb, Pd and the
   delay with motorists yielding, dp = Σ h(i − 0.5) P(Yi) + (Pd − Σ P(Yi)) dgd [primary — read 2026-12-09, the
   table's printed formulas; the HCM 2010 chapter itself unretrieved — verify]), and Fournier's open code,
   complete-streets-los R/pedestrians.R ped.d_twsc(), computes it term for term ("d_g =
   (1/v_v)*(exp(v_v*t_cg) - v_v*t_cg - 1)", "d_gd = d_g / P_d" [primary — read 2026-12-09]). WE TAKE one walker at
   a time (Np = 1, so tc,G = tc): SF has no counts of walkers at its corners. With no driver yielding (every P(Yi) =
   0) HCM 2010's delay reduces to dg, the 2000 equation above [inference — mine: with no yielding Fournier's code
   gives Pd x dgd = dg]; calm.hcm_delay() is that equation, which the calm routes test already uses. The Comfort Map
   takes drivers yielding at the rates in 8. Fdelay
   is the HCM's 0.0401 ln(dp) as in 1, with dp floored at 1 s: a wait of 0 takes Fdelay 0 (Fournier's code), and
   ln of a wait under a second would score it calmer than no wait at all, so the same street would grade better with
   no control than with an all-way stop [inference — mine]. dp has no upper bound in the HCM's equation: on a busy
   street with no signal it runs to hours, and the log keeps that to under a grade (0.92 points at 2,600 vehicles an
   hour across 98 ft).
   Turning cars keep 1's estimate, read as at an all-way stop (6). The signal's seniors' term (3) is off: with no walk
   phase there's no walk and clearance time to finish in. Older walkers count here through the wait (9). Jensen 2012's
   model no longer grades any crossing; the method note keeps it as a check on the ranking.

8. DRIVERS YIELDING. Bryan, 2026-12-09 (docs/decisions/street-safety.md in sf-works, on the yield-rates thread): "Study
   rates are fine -- for crosswalks at stop signs and signals, of course there should be higher rates than that." So
   the wait for a gap in 7, which only a crossing with no signal and no stop sign on the street crossed takes, is HCM
   2010 Chapter 19's delay with motorists yielding at rate My (yield_delay_s()), My from US field studies, not SF
   counts (research/notes/street-safety-2026-12/2026-12-09-driver-yielding-rates.md in sf-works, each row [primary —
   read 2026-12-09]):
     YIELD_MARKED       0.45  a plain marked crosswalk: HCM 6th Exhibit 20-28's 33% over 58 sites and FHWA's Crosswalk
                              Marking Selection Guide's 40% over 32, against 69% at slow two-lane Minnesota sites (Li
                              et al.); 45% is our pick between them [inference — mine].
     YIELD_CONTINENTAL  0.55  a continental (high-visibility) crosswalk on a street posted CONTINENTAL_MAX_MPH (30) or
                              less: FHWA's guide found continental markings about 14 points above plain at 13 of 16
                              matched pairs, with no gain where the 85th percentile speed is over 30 mph, so a faster
                              street takes the plain rate. 55% is our pick, the plain rate plus that gain, rounded down
                              [inference — mine]. A leg counts as continental when it is marked at a corner DataSF
                              g9zy-srvv lists as having a continental crosswalk, though the row doesn't say which leg
                              (lib/walk_comfort.py) [inference — mine].
     YIELD_UNMARKED     0.10  a crossing recorded as unmarked: Li et al.'s Minnesota video of 12 unmarked sites, 9.7%.
     YIELD_NO_RECORD    0.25  a crossing with no record, on any leg, of whether it's marked. OUR ASSUMPTION, not a
                              study's rate (Bryan, 2026-12-10: "Use 25%"): where OpenStreetMap does say, at corners
                              not listed as continental, about 4 in 10 are marked, and 0.43 x 45% + 0.57 x 10% = 25%.
     YIELD_RRFB         0.80  a rectangular rapid flashing beacon: FHWA-HRT-15-044's study averages run 34 to 98%;
                              80% is our pick inside them [inference — mine].
                              Any other active beacon, flasher or lighted crosswalk takes its marking's rate: NCHRP 562
                              measured overhead flashers at 47% push-button and 31% passive, about a plain crosswalk's.
   A pedestrian hybrid beacon (NCHRP 562, 97%) gives drivers a solid red, so the map grades it as a signal, on the
   wait for the walk (lib/signal_sets.py COMFORT_SIGNAL_TYPES), and no yield rate applies. Crossing a street whose cars
   face a stop sign takes no wait at all (6), which reads as every driver stopping: no stop-compliance rate is set,
   since we hold no sourced one, and a full stop is above every uncontrolled rate here, as Bryan's ruling asks.
   L in the HCM's Pb is the crossed street's through lanes, the same lanes as Fw in 1 (arm_figures()). A crossing
   read on several legs takes each leg's wait at its own rate and averages them (gap_wait_s()); a leg OSM leaves
   untagged at a corner g9zy-srvv lists as continental counts as marked with the chance OSM's tags give at such
   corners (lib/walk_comfort.py, MARKED CROSSWALKS), so its wait is that mix of the marked and unmarked waits.

9. OLDER WALKERS' WAIT FOR A GAP. Bryan, 2026-12-14, picked the option "Add slower walkers" (docs/decisions/
   street-safety.md in sf-works), which proposed figuring the gap wait at the same 65+ speeds as 3, since a slower
   walker needs a longer gap and so waits longer. The standard
   method already allows for it: the HCM's critical headway tc = L / Sp + ts takes the walking speed of the people
   crossing as its input, and NCHRP 562's Table A-2 gives 3.5 ft/s "for the general population" and, as search
   results report it, 3.0 ft/s for the older population [web search — verify: the table was read for 3.5 ft/s on
   2026-12-09; the 3.0 ft/s row wasn't reopened on 2026-12-14, when onlinepubs.trb.org reset every connection]. HCM
   2010's own average-delay measure is the mean over the people crossing (Rouphail et al., FHWA-RD-98-107, Table 20,
   "unsignalized crossing delay", as in lib/walk_comfort.py WAIT_CUTS [primary — read 2026-12-09]). So we follow the HCM's equations unchanged
   and change only who is crossing:
     SENIOR_GAP_FPS  Sp for walkers 65 and over: Asher et al.'s mean speeds (3), 0.9 m/s for men (2.95 ft/s) and
                     0.8 m/s for women (2.62 ft/s), each sex's wait figured at its own speed and the two averaged by SF's
                     65+ men and women (senior_gap_wait_s()). Both are at or under the 3.0 ft/s design figure above.
                     A mean speed, not the spread of speeds Asher reports: the HCM's wait at a speed near zero runs
                     without bound, and the HCM uses one speed per group [inference — mine]. With drivers yielding the
                     wait levels off, so on typical crossings the mean speed's wait is within a few seconds of the
                     average over Asher's spread (Fable review, 2026-12-14). Asher's test was a short walk from
                     standing, and 3.5 ft/s already includes older walkers, so like 3 the term is if anything an
                     upper bound.
     the all-ages wait  (1 - s) x the wait at 3.5 ft/s + s x the 65+ wait, s the local 65+ share of residents (3,
                     THE LOCAL 65+ SHARE, now figured at every corner, not only signals), the HCM's average delay per
                     pedestrian over a crowd of that age mix, residents standing in for walkers as at a signal
                     [inference — mine].
   The all-ages wait sets the score's delay term, Fdelay = 0.0401 ln(all-ages wait), and the wait grade (lib/
   walk_comfort.py, THE WAIT GRADE). The panel prints the wait at 3.5 ft/s on its own row, with Fdelay at that wait,
   and the Older residents row carries the 65+ wait and the points the all-ages wait adds over it, so the rows still
   add to the score. The same fold as at a signal: there, older walkers who can't finish rate the crossing F; here they
   wait for their own longer gap, each weighted by the share of residents nearby who are 65+. HCM 2010's own
   pedestrian walking speed rule for sidewalks (4.4 ft/s, or 3.3 ft/s where more than 20% of walkers are elderly, as
   McTrans summarises it, https://mctrans.ce.ufl.edu/?p=8572 [secondary — read 2026-12-14]) moves the whole crowd's
   speed by the same kind of age mix; it is for walking along a street, not crossing, so we don't use its numbers.
"""
import collections
import json
import math
import os
import statistics
import sys

if os.path.dirname(os.path.abspath(__file__)) not in sys.path:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import corner_waits as CW  # noqa: E402  the one wait rule (docstring, 1, dp,d): cycle, WALK interval, start rule

# ---- HCM 2010 p. 18-69 (Huff and Liggett 2014, pp. 14-15, and Fournier ped.I_int()). ----
HCM_CONST = 0.5997
HCM_W_COEF, HCM_W_EXP = 0.681, 0.514
HCM_V_COEF = 0.00569
HCM_S_COEF = 0.00013
HCM_D_COEF = 0.0401
N15_CAP = 225.0   # vehicles per lane per 15 minutes (docstring, 1) [inference — mine]
# The channelization island term, -Nrtci,d (0.0027 n15,mj - 0.1946), is dropped (docstring, 1).
GRADES = [(2.00, "A"), (2.75, "B"), (3.50, "C"), (4.25, "D"), (5.00, "E")]

# ---- Inputs SF's open data lacks (docstring, 1 and 3). ----
TURN_SHARE = 0.10     # HCM default turn percentage [model knowledge — verify]
ROR_SHARE = 0.5       # right turners who turn on red [inference — mine]
# The cycle, the WALK interval, the clearance and the walker's start rule are lib/corner_waits.py's, never copied here.

# ---- Seniors (docstring, 3). ----
M_TO_FT = 1 / 0.3048
SENIOR_MEN, SENIOR_WOMEN, SF_RESIDENTS = 65137, 76962, 873965   # Census 2020 DHC P12, SF County
SENIOR_SHARE = round((SENIOR_MEN + SENIOR_WOMEN) / SF_RESIDENTS, 3)  # 0.163
ASHER = {"men": (0.9, 0.76), "women": (0.8, 0.85)}   # (mean m/s, share under 1.2 m/s)
ASHER_CUT_MPS = 1.2
F_SCORE = GRADES[-1][0]   # 5.00, the HCM's own F threshold: where a walker who can't finish puts the score (docstring, 3)
SENIOR_RADIUS_FT = 1320.0   # a quarter mile, about a 5-minute walk: the residents whose 65+ share a signal takes (docstring, 3)


def _field_timings(path=CW.FIELD):
    """{(crossed street, other street), upper case as the network names them: seconds from WALK to the end of the
    flashing don't walk} from Bryan's field timings (docstring, 3)."""
    with open(path, encoding="utf-8") as f:
        rows = json.load(f)["crossings"]
    return {(r["street_crossed"].upper(), r["at"].upper()): float(r["observed_s"]) for r in rows}


FIELD_WALK = _field_timings()
FIELD_MEDIAN_S = statistics.median(FIELD_WALK.values())   # 32 s, the median of the six timings

# ---- The bicycle score's share (docstring, 5). ----
CPBS_BASELINE = (0.17, 0.49, 0.31, 0.03)   # C.L14, PLTS 2, Table 6 (total column)
COMFORT_TOP_LEVELS = 2                      # levels 1 and 2 are comfortable
# CPBS crossing table, traffic signal, no crossing treatment: {(AADT band, lanes): PLTS} (Swift et al. 2024,
# Tables 8-10). The inputs that stand for each cell are ours [inference — mine]: AADT at the band's middle (the open
# top band at a typical figure for the lane count), lanes "1-2" as 2 and "5+" as 6, peak hour 10% of AADT (the
# residential traffic layer's own K, 0.0999), posted 25 mph to 2 lanes, 30 to 3 and 4, 35 to 5+, and S85 the limit
# plus 5 mph. The street the walker walks along carries 300 vehicles an hour.
CPBS_TABLE = {
    ("low", 2): 1, ("low", 3): 2, ("low", 4): 2, ("low", 6): 3,
    ("mid", 2): 2, ("mid", 3): 2, ("mid", 4): 3, ("mid", 6): 4,
    ("high", 2): 2, ("high", 3): 2, ("high", 4): 3, ("high", 6): 4,
}
CPBS_AADT = {"low": {2: 1500, 3: 1500, 4: 1500, 6: 1500}, "mid": {2: 5000, 3: 5000, 4: 5000, 6: 5000},
             "high": {2: 10000, 3: 15000, 4: 20000, 6: 30000}}
CPBS_K = 0.10
CPBS_LIMIT = {2: 25, 3: 30, 4: 30, 6: 35}
CPBS_MINOR_VPH = 300.0
JENSEN_XPED_SPACING = (3.4307 - -1.8957) / 4   # comfort.XPED_ALPHA, mean gap between its five cut points: 1.33
GRADE_WIDTH = 0.75                               # HCM grades B to E are 0.75 points wide


def logistic(x):
    return 1.0 / (1.0 + math.exp(-x))


def logit(p):
    return math.log(p / (1.0 - p))


def walker_wait_s(net, p, g):
    """The walker's mean wait crossing street group g at corner p, seconds: lib/corner_waits.py's Corners on net's
    blocks and controls, the same object tools/travel/convenience-map.py's crossing_delays() times walks with
    (corner_waits_on()), so comfort and convenience give the same wait at the same corner (docstring, 1, dp,d). At a
    signal it is the HCM's dp,d; at a stop corner 5 s where the crossed street is busy; else 0."""
    cw = getattr(net, "_corners", None)
    if cw is None or cw.mot.__self__ is not net or cw.signal is not net.signal or cw.stopped is not net.stopped:
        cw = net._corners = CW.Corners(net.B, net.signal, net.stopped, net.mot, net.pairs, net.one_way)
    return cw.walk_s(p, sorted({net.B["name"][k] for k in g}))


OTHER_FT = CW.LANE_FT * 2 + CW.PARK_FT   # 38 ft: a two-lane street, the walked street where no corner is given


def street_wait_s(width_ft, other_ft=OTHER_FT):
    """corner_waits' walker wait crossing a street width_ft wide at a signal whose other street is other_ft wide (the
    wider of the two is the major street): for the CPBS fit's cells and crossing() with no corner (docstring, 1)."""
    w, o = float(width_ft), float(other_ft)
    return CW.signal_wait_s("walk", w < o, max(w, o), min(w, o))


def turning_vph(major_vph, minor_vph, ror_share=ROR_SHARE, left_share=1.0):
    """Estimated right turns on red plus permissive lefts across the crosswalk, vehicles an hour (docstring, 1).
    ror_share 0 at a signal with a no-turn-on-red sign; left_share 0 where no left turn crosses the walk on a
    permissive green (a protected left phase, or an exclusive pedestrian phase, which stops every car)."""
    return major_vph / 2.0 * TURN_SHARE * ror_share + minor_vph / 2.0 * TURN_SHARE * left_share


def hcm_terms(lanes, major_vph, s85_mph, turn_vph, delay_s):
    """The HCM terms {"Fw", "Fv", "Fs", "Fdelay", "n15", "turn_vph", "delay_s", "score"} for one crosswalk, island
    term dropped. lanes: drive lanes crossed. major_vph: vehicles an hour crossing the crosswalk (both directions).
    turn_vph: right on red plus permissive left, vehicles an hour. delay_s: the walker's wait for the walk, seconds.
    n15 is vehicles per lane per 15 minutes, capped at N15_CAP."""
    lanes = max(1.0, float(lanes))
    n15 = min(N15_CAP, 0.25 * major_vph / lanes)
    fw = HCM_W_COEF * lanes ** HCM_W_EXP
    fv = HCM_V_COEF * turn_vph / 4.0
    fs = HCM_S_COEF * n15 * s85_mph
    # ln of a wait under a second is negative; floored at 1 s, so no wait ever scores calmer than no wait at all (an
    # all-way stop's 0) and Fdelay never falls as the wait grows (docstring, 7; Fable review, 2026-12-09)
    fd = HCM_D_COEF * math.log(max(1.0, delay_s))
    return {"Fw": fw, "Fv": fv, "Fs": fs, "Fdelay": fd, "n15": n15, "turn_vph": turn_vph, "delay_s": delay_s,
            "score": HCM_CONST + fw + fv + fs + fd}


def grade(score):
    """The HCM 2010 letter grade of a score (docstring, 2): a score exactly on a cutoff takes the better grade."""
    for top, g in GRADES:
        if score <= top:
            return g
    return "F"


# ---- seniors ----
def _ncdf(z):
    return 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))


def _nppf(p):
    """Inverse standard normal by bisection (standard library only)."""
    lo, hi = -10.0, 10.0
    for _ in range(100):
        mid = (lo + hi) / 2
        if _ncdf(mid) < p:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def normal_params(mean, share_under, cut=ASHER_CUT_MPS):
    """(mean, sd) of a normal with this mean whose share under `cut` is share_under. A lognormal can't fit Asher's
    figures (with a mean of 0.9 m/s at least 78% must fall under 1.2 m/s), so speeds are normal. Its few percent below
    zero stand for people who can't walk the crossing at all, and count as unable to finish."""
    return mean, (cut - mean) / _nppf(share_under)


SPEED_PARAMS = {k: normal_params(*v) for k, v in ASHER.items()}
SEX_WEIGHT = {"men": SENIOR_MEN / (SENIOR_MEN + SENIOR_WOMEN), "women": SENIOR_WOMEN / (SENIOR_MEN + SENIOR_WOMEN)}


def walk_time_s(width_ft, field_s=None):
    """(seconds from WALK to the end of the flashing don't walk, source) for a crossing width_ft wide (docstring, 3):
    a field timing where there is one ("timed"), else the median of the field timings ("median"), or SFMTA's minimum
    for the width where that is longer ("minimum")."""
    if field_s is not None:
        return float(field_s), "timed"
    m = CW.crossing_s(width_ft)
    return (m, "minimum") if m > FIELD_MEDIAN_S else (FIELD_MEDIAN_S, "median")


def field_walk_s(net, p, g):
    """Bryan's timing for crossing street group g at signal corner p, or None: the crossed street's name and another
    street's name at the corner match a timed crossing (docstring, 3)."""
    B = net.B
    crossed = {B["name"][k] for k in g if not net.walk_role[k]}
    others = {B["name"][k] for k in net.at[p]} - crossed
    t = [FIELD_WALK[(c, o)] for c in sorted(crossed) for o in sorted(others) if (c, o) in FIELD_WALK]
    return min(t) if t else None


def senior_cant_finish(width_ft, time_s=None):
    """Share of walkers 65 and over too slow to cross width_ft in time_s seconds (walk_time_s() by default), starting
    at the walk."""
    if time_s is None:
        time_s = walk_time_s(width_ft)[0]
    need_fps = width_ft / time_s
    v = need_fps / M_TO_FT   # m/s
    return sum(SEX_WEIGHT[sex] * _ncdf((v - mu) / sd) for sex, (mu, sd) in SPEED_PARAMS.items())


def senior_pts(score, width_ft, time_s=None, share=SENIOR_SHARE):
    """The points the seniors' term adds to a signal score (docstring, 3) [inference — mine]: the share of residents
    who are 65+ (nearby, or SF's by default) times the share of them who can't finish crossing width_ft in time_s,
    counted as rating it F at 5.00."""
    return share * senior_cant_finish(width_ft, time_s) * max(0.0, F_SCORE - score)


FT_PER_DEG_LAT = 111320.0 * M_TO_FT   # feet in a degree of latitude, near enough over SF's 7 miles


def senior_shares(points, blocks, bg_share, radius_ft=SENIOR_RADIUS_FT):
    """The local 65+ share for each point (docstring, 3): [share or None] in points' order. points: [(lon, lat) or
    None]. blocks: [(lon, lat, residents, block group GEOID)]. bg_share: {block group GEOID: 65+ share}. A point with
    no block of residents within radius_ft (straight line) gets None, as does a None point."""
    if not points:
        return []
    lat0 = math.radians(37.76)
    fx, fy = FT_PER_DEG_LAT * math.cos(lat0), FT_PER_DEG_LAT
    cell = collections.defaultdict(list)
    for lon, lat, pop, bg in blocks:
        if pop > 0 and bg in bg_share:
            x, y = lon * fx, lat * fy
            cell[(int(x // radius_ft), int(y // radius_ft))].append((x, y, pop, bg_share[bg]))
    r2 = radius_ft * radius_ft
    out = []
    for pt in points:
        if pt is None:
            out.append(None)
            continue
        x, y = pt[0] * fx, pt[1] * fy
        cx, cy = int(x // radius_ft), int(y // radius_ft)
        w = ws = 0.0
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for bx, by, pop, sh in cell.get((cx + dx, cy + dy), ()):
                    if (bx - x) ** 2 + (by - y) ** 2 <= r2:
                        w += pop
                        ws += pop * sh
        out.append(ws / w if w > 0 else None)
    return out


GAP_WALK_FPS, GAP_START_S = 3.5, 3.0   # Sp and ts of the HCM's gap wait (docstring, 7; NCHRP 562 Table A-2, pp. 68-69)
# Sp for walkers 65 and over (docstring, 9): Asher et al.'s mean speed for each sex, ft/s
SENIOR_GAP_FPS = {sex: mean * M_TO_FT for sex, (mean, _u) in ASHER.items()}


def gap_delay_s(width_ft, vph, lanes=1, yield_rate=0.0, fps=GAP_WALK_FPS):
    """The HCM's mean pedestrian wait for a gap, seconds, crossing a street width_ft wide carrying vph two-way vehicles
    an hour with no signal (docstring, 7 and 8): tc = L / Sp + ts and, with no driver yielding, dp = dg = (1 / v)(e^(v
    tc) - v tc - 1); with yield_rate My of drivers yielding across `lanes` through lanes, yield_delay_s(). fps: Sp, the
    walker's speed, 3.5 ft/s by default (docstring, 9 for older walkers)."""
    import calm
    tc = width_ft / fps + GAP_START_S
    if yield_rate <= 0:
        return calm.hcm_delay(vph, tc)
    return yield_delay_s(vph, tc, lanes, yield_rate)


def yield_delay_s(vph, tc, lanes, yield_rate):
    """HCM 2010 Chapter 19's mean pedestrian delay at a crossing with no signal, drivers yielding at rate My
    (docstring, 8), one walker at a time (Np = 1, so tc,G = tc): vph two-way vehicles an hour, tc the critical headway,
    s, across `lanes` through lanes (at least 1). Term for term as Fournier's ped.d_twsc(), its one-, two- and
    three-lane P(Yi) written as the one binomial sum they expand from:
        Pb = 1 - e^(-tc v / L), Pd = 1 - (1 - Pb)^L, dg = (1/v)(e^(v tc) - v tc - 1), dgd = dg / Pd,
        h = (1/v - (tc + 1/v) e^(-v tc)) / (1 - e^(-v tc)), n = round(e^(v tc)),
        P(Yi) = (Pd - sum_{j<i} P(Yj)) * sum_{k=1..L} C(L, k) Pb^k (1 - Pb)^(L-k) My^k / Pd,
        dp = sum_{i=1..n} h (i - 0.5) P(Yi) + (Pd - sum_{i=1..n} P(Yi)) dgd.
    With My = 0 every P(Yi) is 0 and dp = Pd dgd = dg, the no-yield wait. The sum stops once what is left of Pd is
    under 1e-12 (its later terms add nothing), or at a million events on a street so busy e^(v tc) runs past that."""
    v = vph / 3600.0
    if v <= 0:
        return 0.0
    L = max(1, int(round(lanes)))
    x = v * tc
    dg = (math.exp(x) - x - 1) / v
    if yield_rate <= 0:
        return dg
    pb = 1 - math.exp(-x / L)
    pd = 1 - (1 - pb) ** L
    if pd <= 0:
        return 0.0
    dgd = dg / pd
    h = ((1 / v) - (tc + 1 / v) * math.exp(-x)) / (1 - math.exp(-x))
    n = int(round(math.exp(min(x, 14.0))))   # e^14 is 1.2 million events
    q = sum(math.comb(L, k) * pb ** k * (1 - pb) ** (L - k) * yield_rate ** k for k in range(1, L + 1)) / pd
    s = t1 = 0.0
    for i in range(1, n + 1):
        py = (pd - s) * q
        s += py
        t1 += h * (i - 0.5) * py
        if pd - s < 1e-12:
            break
    return t1 + (pd - s) * dgd


# Drivers' yield rate My at a crossing with no signal and no stop sign (docstring, 8): US field studies' rates, which
# Bryan accepted on 2026-12-09 ("Study rates are fine"), not SF counts.
YIELD_MARKED = 0.45        # plain marked crosswalk
YIELD_CONTINENTAL = 0.55   # continental crosswalk on a street posted CONTINENTAL_MAX_MPH or less
YIELD_UNMARKED = 0.10      # recorded as having no marked crosswalk
# No record of whether the crosswalk is marked: our assumption, Bryan's ruling of 2026-12-10 ("Use 25%"), not a study's
# rate: the marked and unmarked rates weighted by the share marked where OpenStreetMap does say.
YIELD_NO_RECORD = 0.25
YIELD_RRFB = 0.80          # rectangular rapid flashing beacon
CONTINENTAL_MAX_MPH = 30


def gap_wait_s(width_ft, vph, lanes, marked, fps=GAP_WALK_FPS):
    """The wait for a gap at a crossing with no signal and no stop sign (docstring, 8). marked: [(weight, My)], each
    part of the crossing's legs with its own drivers' yield rate, the waits averaged by weight; a number is the share
    of legs with a plain marked crosswalk, YIELD_MARKED there and YIELD_UNMARKED on the rest; None, no driver yields
    (the HCM's dg). fps: the walker's speed (gap_delay_s())."""
    if marked is None:
        return gap_delay_s(width_ft, vph, fps=fps)
    if not isinstance(marked, (list, tuple)):
        f = min(1.0, max(0.0, marked))
        marked = [(f, YIELD_MARKED), (1 - f, YIELD_UNMARKED)]
    tot = sum(w for w, _ in marked)
    if tot <= 0:
        return gap_delay_s(width_ft, vph, lanes, YIELD_UNMARKED, fps=fps)
    return sum(w * gap_delay_s(width_ft, vph, lanes, my, fps=fps) for w, my in marked if w > 0) / tot


def senior_gap_wait_s(width_ft, vph, lanes, marked):
    """The wait for a gap of walkers 65 and over (docstring, 9) [inference — mine]: gap_wait_s() at each sex's mean
    speed (SENIOR_GAP_FPS), averaged by SF's 65+ men and women."""
    return sum(SEX_WEIGHT[sex] * gap_wait_s(width_ft, vph, lanes, marked, fps) for sex, fps in SENIOR_GAP_FPS.items())


def all_ages_wait_s(wait_s, senior_wait_s, share):
    """The HCM's average delay per pedestrian over walkers of whom `share` are 65+ (docstring, 9) [inference — mine]."""
    return (1.0 - share) * wait_s + share * senior_wait_s


def crossing(lanes, major_vph, s85_mph, minor_vph, width_ft, delay_s=None, ror_share=ROR_SHARE, left_share=1.0,
             all_way=False, field_s=None, senior_share=SENIOR_SHARE, gap=False, marked=None):
    """Everything about one signalized crossing: HCM terms and "score", "walk_time_s" and "walk_time_src" (the time
    to cross, walk_time_s()), "senior_cant" (the share of 65+ walkers who can't finish in it), "senior_pts" (the points
    that adds), "graded_score" (the two together) and "grade", its HCM letter (docstring, 2 and 3). delay_s: the
    walker's wait (walker_wait_s() at a corner of the network; None, street_wait_s() for a street width_ft wide).
    field_s: Bryan's timing of this crossing, if any. senior_share: the 65+ share of residents nearby
    (local_senior_share(); SF's by default). all_way: the same crossing at an all-way stop (docstring, 6): no
    signal wait in the HCM score and no seniors' term. gap: a crossing with no signal or all-way stop (docstring, 7):
    the HCM's wait for a gap in place of the signal wait, and in place of the seniors' term the older walkers' wait
    (docstring, 9: "senior_wait_s", "wait_all_s", the all-ages wait setting the score). marked: with gap, the drivers' yield
    rates over the crossing's legs, gap_wait_s()'s [(weight, My)] or a share marked (docstring, 8)."""
    if gap:
        delay_s = gap_wait_s(width_ft, major_vph, lanes, marked)
    elif delay_s is None:
        delay_s = street_wait_s(width_ft)
    timed = not (all_way or gap)   # only a signal has a walk and clearance time
    turn = turning_vph(major_vph, minor_vph, ror_share, left_share)
    t = hcm_terms(lanes, major_vph, s85_mph, turn, 0.0 if all_way else delay_s)
    ws, wsrc = walk_time_s(width_ft, field_s) if timed else (None, None)
    cant = senior_cant_finish(width_ft, ws) if timed else 0.0
    extra = {}
    if gap:   # OLDER WALKERS' WAIT FOR A GAP (docstring, 9): the all-ages wait sets Fdelay; the rise over the 3.5 ft/s
        # wait is the older residents' points
        w65 = senior_gap_wait_s(width_ft, major_vph, lanes, marked)
        wall = all_ages_wait_s(delay_s, w65, senior_share)
        pts = hcm_terms(lanes, major_vph, s85_mph, turn, wall)["score"] - t["score"]
        extra = {"senior_wait_s": w65, "wait_all_s": wall}
    else:
        pts = senior_share * cant * max(0.0, F_SCORE - t["score"])
    return dict(t, walk_time_s=ws, walk_time_src=wsrc, senior_cant=cant, senior_share=senior_share, senior_pts=pts,
                graded_score=t["score"] + pts, grade=grade(t["score"] + pts), **extra)


# ---- on the SF network (docstring, 1 and 3) ----
HERE = os.path.dirname(os.path.abspath(__file__))
CURB_WIDTHS = os.path.join(os.path.dirname(HERE), "data", "extract", "curb-widths", "curb-widths.json")
CENSUS_BLOCKS = os.path.join(os.path.dirname(HERE), "data", "extract", "census-blocks", "2020.json")
CENSUS_BG_P12 = os.path.join(os.path.dirname(HERE), "data", "extract", "census-dhc", "p12-blockgroups.json")
SLOW_MPH = 15                      # comfort.SLOW_MPH
LANE_FT, PARK_FT = 11, 16          # calm.LANE_FT, calm.PARK_FT: the width calm.py gives a street with no figure
MIN_TWO_WAY_FT = 20.0              # lane_room.py: narrower on a two-way street is a polygon or sidewalk error


MIN_FT_PER_LANE = 10.0             # a narrower width is a polygon or sidewalk error (Fable review, 2026-11-30)


def load_senior_inputs(blocks_path=CENSUS_BLOCKS, bg_path=CENSUS_BG_P12):
    """(blocks [(lon, lat, residents, block group GEOID)], {block group GEOID: 65+ share}) from the census extracts
    (docstring, 3). Fails loudly when either is missing, since every signal would quietly take the citywide share."""
    blocks = [(r["lon"], r["lat"], r["pop"], r["geoid"][:12])
              for r in json.load(open(blocks_path, encoding="utf-8"))["records"]]
    bg = {r["geoid"]: r["a65"] / r["total"] for r in json.load(open(bg_path, encoding="utf-8"))["records"] if r["total"]}
    return blocks, bg


def local_senior_share(net, p):
    """(65+ share of residents within SENIOR_RADIUS_FT of corner p, "local"), or (SENIOR_SHARE, "citywide") where
    nobody lives in the radius or the network has no corner points (docstring, 3 and 9)."""
    if getattr(net, "_sig", None) is None:
        net._sig = Inputs(net)
    v = net._sig.senior.get(p)
    return (v, "local") if v is not None else (SENIOR_SHARE, "citywide")


class Inputs:
    """What a ComfortNetwork needs for its signals, read once: curb widths, SF's v85 to limit ratios and each signal
    corner's local 65+ share (docstring, 3 and 9; from net.node_pts, the corners' (lon, lat), which comfort.load() sets)."""

    def __init__(self, net, widths=None, senior_inputs=None):
        if widths is None:
            # fail loudly: without the file every signal would quietly take the lanes rule
            widths = json.load(open(CURB_WIDTHS, encoding="utf-8"))["ft"]
        self.widths = widths
        sp = net.inputs["speed"]
        B = net.B
        self.v85 = [sp[c][0] if c in sp and sp[c][4] == "count" else None for c in B["cnn"]]
        r = {"res": [], "main": []}
        for i, v in enumerate(self.v85):
            if v is not None and B["mph"][i]:
                r["res" if B["cls"][i] == 5 else "main"].append(v / B["mph"][i])
        allr = sorted(r["res"] + r["main"])
        self.ratio = {k: _median(v or allr) if (v or allr) else 1.0 for k, v in r.items()}
        per = collections.defaultdict(list)
        for i, v in net.vol.items():   # blocks closed to private cars aren't in comfort's class medians either
            if not net.walk_role[i] and traffic_lanes(net, i) and i not in getattr(net, "car_free", ()):
                per[B["cls"][i]].append(v / traffic_lanes(net, i))
        # the same medians comfort.ComfortNetwork.mot() gives a block with no figure (comfort.class_per_lane())
        self.per_lane = {c: _median(v) for c, v in per.items()}
        pts = getattr(net, "node_pts", None)
        self.senior = {}
        if pts:
            blocks, bg = senior_inputs or load_senior_inputs()
            # every corner: a signal's seniors' term (3) and a crossing's older walkers' wait for a gap (9)
            ix = [p for p in range(len(pts)) if pts[p] is not None]
            self.senior = dict(zip(ix, senior_shares([pts[p] for p in ix], blocks, bg)))


def traffic_lanes(net, i):
    """The lanes estimated traffic is counted on (comfort.ComfortNetwork.traffic_lanes())."""
    return net.traffic_lanes(i) if hasattr(net, "traffic_lanes") else net.road_lanes(i)


def class_vph(net, i):
    """Two-way vehicles an hour for block i (a divided street's pair together) with no figure of its own: its class's
    median per lane times its lanes, since a class median alone gives a two-lane street a six-lane street's traffic
    (Fable review, 2026-11-30). Blocks take the same rule (comfort.ComfortNetwork.mot()), so a street with no figure
    carries one volume at its signals, its other crossings and along its blocks."""
    if i in net.vol:
        return float(net.vol[i])
    f = net.vol_factor(i) if hasattr(net, "vol_factor") else 1.0
    return net._sig.per_lane.get(net.B["cls"][i], 0.0) * traffic_lanes(net, i) * f


def _median(v):
    v = sorted(v)
    return (v[(len(v) - 1) // 2] + v[len(v) // 2]) / 2.0


def s85(net, i):
    """(85th percentile mph, "count" or "limit") for block i: SFMTA's count, else the limit (a Slow Street's capped at
    comfort's SLOW_MPH) times the ratio."""
    f = net.spd_factor(i) if hasattr(net, "spd_factor") else 1.0   # a time of day's speed factor (comfort.py)
    x = net._sig.v85[i]
    if x is not None:
        return x * f, "count"
    B = net.B
    limit = min(B["mph"][i], SLOW_MPH) if net.slow(i) else B["mph"][i]
    return limit * net._sig.ratio["res" if B["cls"][i] == 5 else "main"] * f, "limit"


def width_ft(net, i):
    """(curb-to-curb feet, "row" or "lanes") for block i."""
    w = net._sig.widths.get(net.B["cnn"][i])
    lanes = net.B["lanes"][i]
    if w is not None and w >= MIN_FT_PER_LANE * lanes and (net.one_way(i) or w >= MIN_TWO_WAY_FT):
        return w, "row"
    return LANE_FT * lanes + PARK_FT, "lanes"


def street_arms(net, g):
    """The crossed street group g split into arms (calm.street_arms(): a divided pair is one arm)."""
    import calm
    return calm.street_arms(g, net.pairs)


def parked(net, k):
    """Block k's own parking census shows a parking lane on its curb (comfort.walk_inputs() park_lane_m)."""
    f = getattr(net, "ped_inputs", None)
    return bool(f and f(k).get("park_lane_m"))


def arm_width(net, arm):
    """(curb-to-curb feet, sources) of one arm, a divided pair's carriageways added. A carriageway with no usable curb
    width takes LANE_FT a lane, and the arm's fallback carriageways add PARK_FT once per carriageway whose census shows
    parking, or once where none does (docstring, 3), so a divided pair's two fallbacks don't count 16 ft twice."""
    ws = [width_ft(net, k) for k in arm]
    if len(arm) == 1:
        return ws[0][0], [ws[0][1]]
    fb = [k for k, (_w, src) in zip(arm, ws) if src == "lanes"]
    w = sum(w for w, src in ws if src == "row") + sum(LANE_FT * net.B["lanes"][k] for k in fb)
    if fb:
        w += PARK_FT * max(1, sum(1 for k in fb if parked(net, k)))
    # Crossing a divided street in two stages, waiting on the median between the carriageways (a shorter gap for
    # each, HCM 2010's two-stage crossing), is a pending decision: until it's made, the arm is one crossing of both.
    return w, [src for _w, src in ws]


def arm_figures(net, g):
    """(lanes, two-way vehicles an hour or None, width ft, width source) across the arms of g: lanes and width added
    within a divided pair (arm_width()), then the widest arm; volume per calm.arm_vehicles() (a pair's two-way total
    once, half of it on a carriageway met without its partner), then the busiest arm."""
    import calm
    lanes, vols, widths, srcs = [], [], [], []
    for arm in street_arms(net, g):
        lanes.append(sum(net.B["lanes"][k] for k in arm))
        v = calm.arm_vehicles(arm, net.pairs, net.vol)
        if v is not None:
            vols.append(v)
        w, src = arm_width(net, arm)
        widths.append(w)
        srcs += src
    return max(lanes), (max(vols) if vols else None), max(widths), ("row" if all(x == "row" for x in srcs) else "lanes")


def score(net, j, p, g, all_way=False, gap=False, marked=None):
    """One walking crossing of street group g (block indexes) at signal corner p, arriving on block j: the
    crossing() figures plus each input and where it came from. all_way: p is an all-way stop (docstring, 6). gap: p
    has no signal and isn't an all-way stop, so the walker waits for a gap (docstring, 7). marked: with gap, the drivers'
    yield rates over g's legs, as gap_wait_s() takes them (docstring, 8); None, no driver yields."""
    if getattr(net, "_sig", None) is None:
        net._sig = Inputs(net)
    lanes, v, w, width_src = arm_figures(net, g)
    if getattr(net, "lanes_at", None):   # the lanes counted at the crosswalk (walk_comfort.py LANES); the traffic, the width and the waits stay on the blocks' own
        lanes = net.lanes_crossed(p, g)
    vol_src = "layer"
    if v is None:   # no figure for the crossed street: its class's median per lane, times its lanes
        f = net.vol_factor if hasattr(net, "vol_factor") else (lambda k: 1.0)
        was = getattr(net, "layer_lanes", {})   # the lanes the medians count on, as traffic_lanes()
        wide = max(sum(was.get(k, net.B["lanes"][k]) for k in arm) for arm in street_arms(net, g))
        v, vol_src = max(net._sig.per_lane.get(net.B["cls"][k], 0.0) * f(k) for k in g) * wide, "class"
    sp = [s85(net, k) for k in g]
    speed = sum(x for x, _ in sp) / len(sp)
    # A fix state (analysis/crash-profiles/outcomes.py) can take turning cars out of the walk: an exclusive pedestrian
    # phase stops every car while people cross (excl_ped), a protected left phase ends permissive lefts (prot_left).
    # Both act through the HCM's own turning term, Fv, which counts only right turns on red and permissive lefts.
    sig = not (all_way or gap)   # signal treatments apply only at a signal
    excl = sig and p in getattr(net, "excl_ped", ())
    ntor = excl or (sig and p in getattr(net, "ntor", ()))
    no_left = excl or (sig and p in getattr(net, "prot_left", ()))
    wait = walker_wait_s(net, p, g)
    share, share_src = local_senior_share(net, p)
    out = crossing(lanes, v, speed, net.mot(j), w, delay_s=wait, ror_share=0.0 if ntor else ROR_SHARE,
                   left_share=0.0 if no_left else 1.0, all_way=all_way, gap=gap, marked=marked,
                   field_s=field_walk_s(net, p, g) if sig else None, senior_share=share)
    out.update(senior_share_src=share_src, wait_s=wait, no_turn_on_red=ntor, lanes=lanes, vph=v, s85=speed, minor_vph=net.mot(j), width_ft=w, vol_src=vol_src,
               s85_src="count" if all(src == "count" for _, src in sp) else "limit", width_src=width_src)
    return out


# ---- the bicycle score's anchor (docstring, 5) ----
def cpbs_cell_scores():
    """[(PLTS, HCM walking score)] for every no-treatment signal cell of CPBS's table, with CPBS_* inputs."""
    out = []
    for (band, lanes), plts in sorted(CPBS_TABLE.items()):
        v = CPBS_AADT[band][lanes] * CPBS_K
        s85 = CPBS_LIMIT[lanes] + 5
        t = hcm_terms(lanes, v, s85, turning_vph(v, CPBS_MINOR_VPH), street_wait_s(CW.LANE_FT * lanes + CW.PARK_FT))
        out.append((plts, t["score"]))
    return out


def plts_line():
    """(slope, intercept): least squares line of HCM score on PLTS over CPBS's signal cells."""
    pts = cpbs_cell_scores()
    n = len(pts)
    mx = sum(p for p, _ in pts) / n
    my = sum(sc for _, sc in pts) / n
    m = sum((p - mx) * (sc - my) for p, sc in pts) / sum((p - mx) ** 2 for p, _ in pts)
    return m, my - m * mx


def plts2_score():
    """The HCM score the PLTS line puts at level 2 (docstring, 5)."""
    m, c = plts_line()
    return c + 2 * m


# ---- Biking straight through a signal (docstring, 5) ----
# HCM 2010 bicycle score at a signalized intersection, Huff and Liggett 2014, Table 9 p. 40 and p. 41.
BIKE_CONST = 4.1324
BIKE_WCD_COEF = 0.0153     # per foot of the cross street's curb-to-curb width
BIKE_WT_COEF = 0.2144      # per foot of the rider's operating space, Wt
BIKE_V_COEF = 0.0066       # per vehicle per through lane per 15 minutes on the approach
OUTSIDE_LANE_FT = 11.0     # Wol, calm.LANE_FT: SF's lane widths aren't in the held data [inference — mine]
BIKE_LANE_FT = 5.0         # Wbl for any bike lane or separated lane on the approach [inference — mine]
JENSEN_XBIKE_SPACING = (5.4034 - -0.1837) / 4   # comfort.XBIKE_ALPHA, mean gap between its five cut points: 1.40


def bike_terms(cross_width_ft, wt_ft, approach_vph, approach_lanes):
    """The HCM bicycle terms {"Fw", "Fv", "n15", "score"} for riding straight through a signal. cross_width_ft: the
    street crossed, curb to curb. wt_ft: outside lane plus bike lane (the shoulder term is 0, parking being taken).
    approach_vph: the street ridden, two-way vehicles an hour. approach_lanes: its drive lanes, both directions. The
    per-lane flow is the same for a one-way street (all of it one way) and a two-way one (half each way on half the
    lanes), and is capped at N15_CAP as the walking score's is."""
    n15 = min(N15_CAP, approach_vph / (4.0 * max(1.0, float(approach_lanes))))
    fw = BIKE_WCD_COEF * cross_width_ft - BIKE_WT_COEF * wt_ft
    fv = BIKE_V_COEF * n15
    return {"Fw": fw, "Fv": fv, "n15": n15, "score": BIKE_CONST + fw + fv}


def bike_fit(b=JENSEN_XBIKE_SPACING, anchor=None):
    """{"B", "A", "score_at_plts2"}: the HCM score CPBS's PLTS 2 sits at, put at C.L14's 66%, with Jensen's bicycle
    crossing spacing for B (docstring, 5) [inference — mine]."""
    s2 = round(plts2_score(), 3) if anchor is None else anchor
    a = logit(sum(CPBS_BASELINE[:COMFORT_TOP_LEVELS])) + b * s2
    return {"B": round(b, 3), "A": round(a, 3), "score_at_plts2": round(s2, 3)}


BIKE_FIT = {"B": 1.397, "A": 3.712, "score_at_plts2": 2.183}


def bike_share_from_score(score, a=None, b=None):
    return logistic((BIKE_FIT["A"] if a is None else a) - (BIKE_FIT["B"] if b is None else b) * score)


def bike_fit_band():
    """The bicycle conversion under each alternative (docstring, 5): {name: fit}."""
    plts2 = [sc for p, sc in cpbs_cell_scores() if p == 2]
    return {"central": bike_fit(), "walking_spacing": bike_fit(JENSEN_XPED_SPACING),
            "grade_is_a_level": bike_fit(JENSEN_XBIKE_SPACING / GRADE_WIDTH),
            "anchor_low": bike_fit(anchor=min(plts2)), "anchor_high": bike_fit(anchor=max(plts2))}


def bike_crossing(cross_width_ft, approach_vph, approach_lanes, bike_lane_ft=0.0):
    """Everything about riding straight through one signal: HCM terms, grade and share comfortable."""
    t = bike_terms(cross_width_ft, OUTSIDE_LANE_FT + bike_lane_ft, approach_vph, approach_lanes)
    return dict(t, grade=grade(t["score"]), share=bike_share_from_score(t["score"]))


def bike_score(net, j, p, g):
    """Riding along block j straight through signal corner p across street group g: bike_crossing() averaged over
    the approach's facilities (comfort.facilities(): the share of its directions with a bike lane), plus inputs."""
    if getattr(net, "_sig", None) is None:
        net._sig = Inputs(net)
    _, _, w, width_src = arm_figures(net, g)
    v, lanes = class_vph(net, j), net.road_lanes(j)
    parts = [(f, bike_crossing(w, v, lanes, BIKE_LANE_FT if fac else 0.0)) for f, fac in net.facilities(j)]
    out = dict(max(parts, key=lambda x: x[0])[1]) if parts else bike_crossing(w, v, lanes)
    if parts:
        out["share"] = sum(f * x["share"] for f, x in parts)
    out.update(approach_vph=v, approach_lanes=lanes, width_ft=w, width_src=width_src,
               bike_lane_frac=sum(f for f, fac in net.facilities(j) if fac))
    return out


if __name__ == "__main__":
    import json
    print(json.dumps({"bike_fit": bike_fit(), "bike_band": bike_fit_band(), "cells": cpbs_cell_scores(),
                      "speed_params": SPEED_PARAMS}, indent=1))
