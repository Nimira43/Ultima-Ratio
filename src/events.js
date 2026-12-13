// Prototype content: one opening feed, two crisis cards and their endings.
// In the full game this moves to JSON; the effects here are plain functions
// so the prototype stays small.

export const RUNGS = [
  'Diplomatic protest',
  'Sanctions and expulsions',
  'Cyber and covert action',
  'Exercises and posturing',
  'Raised readiness',
  'Blockade or limited clash',
  'Conventional war',
  'Nuclear alert',
  'Limited nuclear use',
  'Strategic exchange',
]

// Reports that arrive on a schedule (game hours from the start)
export const FEED_SCRIPT = [
  {
    atHours: 10,
    text: 'Moscow announces a snap readiness exercise in the Kaliningrad region.',
    src: 'Open source',
    conf: 'high',
    tension: 5,
  },
  {
    atHours: 30,
    text: 'Finland reports damage to an undersea data cable in the Gulf of Finland. Cause unknown.',
    src: 'Ally (Finland)',
    conf: 'medium',
    tension: 6,
  },
  {
    atHours: 50,
    text: 'Baltic air-policing jets scramble to intercept aircraft flying without transponders.',
    src: 'Ally (Lithuania)',
    conf: 'high',
    tension: 4,
  },
  {
    atHours: 56,
    text: 'Beijing calls for "restraint by all parties" in Northern Europe and offers to host talks.',
    src: 'Open source',
    conf: 'high',
    tension: 0,
  },
  {
    atHours: 62,
    text: 'Russian Baltic Fleet units leave port earlier than scheduled.',
    src: 'Signals intelligence',
    conf: 'medium',
    tension: 6,
  },
]

// Reports used if the crisis fades instead of escalating
export const QUIET_FEED = [
  {
    afterHours: 6,
    text: 'The Swedish Navy ends its search off Gotland.',
    src: 'Ally (Sweden)',
    conf: 'high',
    tension: -4,
  },
  {
    afterHours: 12,
    text: 'Moscow and Brussels agree to a meeting of military attachés.',
    src: 'Open source',
    conf: 'high',
    tension: -3,
  },
]

export const EVENTS = {
  baltic_sub_contact: {
    id: 'baltic_sub_contact',
    title: 'Unidentified submarine contact',
    region: 'baltic',
    regionLabel: 'Baltic Sea',
    band: 'crisis',
    deadlineMinutes: 40,
    briefing:
      'The Swedish Navy reports a submerged contact inside its territorial waters near Gotland, close to a power cable damaged last month. It is not answering signals. Stockholm wants to know whether NATO will back a forced surfacing.',
    source: 'Ally (Sweden), hull sonar',
    confidence: 60,
    truthChance: () => 0.65,
    infoActions: [
      {
        id: 'patrol',
        label: 'Send a maritime patrol aircraft sweep',
        cost: 15,
        run(card) {
          const accurate = Math.random() < 0.85
          const reportsSub = accurate ? card.truth : !card.truth
          card.confidence = Math.max(card.confidence, 85)
          return reportsSub
            ? 'Patrol aircraft: magnetic anomaly consistent with a large submarine.'
            : 'Patrol aircraft: no contact found. A false return, or the boat has gone deep.'
        },
      },
      {
        id: 'sonar',
        label: 'Ask Sweden for the raw sonar data',
        cost: 8,
        run(card) {
          const accurate = Math.random() < 0.7
          const reportsSub = accurate ? card.truth : !card.truth
          card.confidence = Math.max(card.confidence, 70)
          return reportsSub
            ? 'Analysts: the acoustic signature is consistent with a diesel-electric submarine.'
            : 'Analysts: the signature is ambiguous. It could be biological, or a civilian vessel.'
        },
      },
      {
        id: 'hotline',
        label: 'Call Moscow on the hotline',
        cost: 10,
        run(card, api) {
          api.tension(-3)
          return 'Moscow: "No Russian vessel is operating in Swedish waters. We regard these accusations as a provocation."'
        },
      },
    ],
    options: [
      {
        id: 'track',
        label: 'Track and shadow',
        advice: 'Secretary of State: "Keep it quiet and keep watching."',
        apply(card, api) {
          api.tension(2)
          api.cohesion(2)
          return {
            text: card.truth
              ? 'The contact slips away into the open Baltic after six hours. Stockholm is uneasy, but grateful for the support.'
              : 'Contact lost. Analysts now think it was a false return. Stockholm thanks you for taking it seriously.',
          }
        },
      },
      {
        id: 'surface',
        label: 'Back Sweden: force it to surface',
        advice: 'Defence Secretary: "Show resolve. Make them come up."',
        apply(card, api) {
          if (card.truth) {
            api.tension(14)
            api.support(4)
            api.rung(4)
            api.rival('russia', 4)
            return {
              text: 'Swedish corvettes drop warning charges and a Russian submarine surfaces. Moscow calls it "piracy" and moves bombers to forward airfields.',
            }
          }
          api.tension(3)
          api.cohesion(-4)
          api.support(-3)
          return {
            text: 'Warning charges are dropped and nothing surfaces. The press wants to know what the Navy was chasing.',
          }
        },
      },
      {
        id: 'ignore',
        label: 'Log it and take no action',
        advice: 'Chief of Staff: "Not our waters. Not our fight."',
        apply(card, api) {
          api.cohesion(-10)
          if (card.truth) {
            api.tension(4)
            return {
              text: 'Days later, Swedish divers find fresh damage to a second cable. Stockholm asks openly whether NATO guarantees mean anything.',
            }
          }
          api.tension(-2)
          return {
            text: 'The contact is never seen again. Sweden is quietly furious that you would not even look.',
          }
        },
      },
    ],
    defaultOption: 'track',
    defaultNote: 'If you do not decide, the Navy will track and shadow under standing orders.',
    timeoutNote: 'The Navy tracks and shadows the contact under standing orders.',
  },

  launch_warning: {
    id: 'launch_warning',
    title: 'Launch warning',
    region: 'barents',
    regionLabel: 'Barents Sea',
    band: 'critical',
    deadlineMinutes: 4,
    briefing:
      'Early-warning radar reports three ballistic missile tracks rising from the Barents Sea. One satellite sensor agrees; the second has not reported. Flight time to the continental United States is short.',
    source: 'Early-warning radar and one satellite sensor',
    confidence: 55,
    truthChance: (state) => (state.tension >= 85 ? 0.3 : 0.04),
    infoActions: [
      {
        id: 'second_sensor',
        label: 'Wait for the second satellite sensor',
        cost: 1.5,
        run(card) {
          const accurate = Math.random() < 0.95
          const confirms = accurate ? card.truth : !card.truth
          card.confidence = Math.max(card.confidence, 90)
          return confirms
            ? 'Second sensor confirms launch plumes.'
            : 'Second sensor sees nothing. No launch plumes confirmed.'
        },
      },
      {
        id: 'norad',
        label: 'Ask NORAD for a track assessment',
        cost: 1,
        run(card) {
          const accurate = Math.random() < 0.8
          const ballistic = accurate ? card.truth : !card.truth
          card.confidence = Math.max(card.confidence, 75)
          return ballistic
            ? 'NORAD: the tracks are behaving like ballistic missiles.'
            : 'NORAD: the tracks are inconsistent. Possible sensor fault or reflection.'
        },
      },
      {
        id: 'hotline',
        label: 'Hotline to Moscow',
        cost: 1,
        run(card, api) {
          if (card.truth) return 'No answer. The line rings out.'
          api.tension(-5)
          return 'A duty officer answers: "We have launched nothing. Repeat, nothing. Check your systems."'
        },
      },
    ],
    options: [
      {
        id: 'hold',
        label: 'Hold. Treat it as a possible false alarm',
        advice: 'National Security Adviser: "A first strike would be hundreds of missiles, not three."',
        apply(card, api) {
          if (card.truth) {
            api.rung(9)
            return {
              text: 'Three detonations reported over missile fields in the northern plains.',
              ending: {
                title: 'Limited nuclear war',
                text: 'Three warheads detonated over remote missile fields. Your forces were not on alert, but most survived. Moscow claims an unauthorised launch by a single submarine crew. Whether you believe it is the next decision, and the full game will ask it of you.',
              },
            }
          }
          api.tension(-12)
          return {
            text: 'Engineers trace the tracks to a sensor fault. Nothing else happens.',
            ending: {
              title: 'Détente',
              text: 'The tracks were a sensor fault: sunlight on high cloud, much as in 1983. Because you waited, nothing else happened. A week later Moscow proposes a joint early-warning data centre, an idea agreed once before and never built. Your restraint is quietly famous inside the Pentagon, and nowhere else.',
            },
          }
        },
      },
      {
        id: 'alert',
        label: 'Raise forces to nuclear alert',
        advice: 'Chairman of the Joint Chiefs: "Get the bombers airborne. It buys us options."',
        apply(card, api) {
          api.rung(8)
          api.rival('russia', 8)
          if (card.truth) {
            return {
              text: 'Three detonations reported over missile fields in the northern plains. Your bombers are already airborne.',
              ending: {
                title: 'Limited nuclear war',
                text: 'Three warheads detonated over remote missile fields. Your bombers were already airborne and your forces are intact. Moscow is silent. The world waits on your next order.',
              },
            }
          }
          api.tension(18)
          return {
            text: 'Bombers launch. Hours later, engineers trace the tracks to a sensor fault.',
            ending: {
              title: 'Cold peace',
              text: 'The bombers were airborne for nine hours before engineers traced the fault. Moscow saw them go and raised its own alert, and for one night both arsenals stood ready. Both sides stood down, but the trust built over the past month is gone, and the press has the story.',
            },
          }
        },
      },
      {
        id: 'launch',
        label: 'Launch on warning',
        advice: 'STRATCOM: "If we wait and it is real, we lose part of our force."',
        apply(card, api) {
          api.rung(10)
          api.rival('russia', 10)
          api.tension(100)
          return {
            text: 'Launch orders authenticated.',
            ending: card.truth
              ? {
                  title: 'Annihilation',
                  text: 'The attack was real, and so was your answer. Within the hour, every side had fired. There is no epilogue.',
                }
              : {
                  title: 'Annihilation',
                  text: 'The tracks were a sensor fault: sunlight on high cloud, much as in 1983. Your missiles were not. Moscow saw them coming, and its doctrine did the rest. There is no epilogue.',
                },
          }
        },
      },
    ],
    defaultOption: 'alert',
    defaultNote: 'If you do not decide, STRATCOM will raise forces to nuclear alert under standing doctrine.',
    timeoutNote: 'STRATCOM raises forces to nuclear alert under standing doctrine.',
  },
}
