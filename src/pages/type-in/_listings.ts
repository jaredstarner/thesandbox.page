// The readers' programs in this issue of Carriage Return, with the copy that
// runs beside them. Every listing here is real Linnet BASIC: the magazine
// prints it, the cover tape carries it, and the photographs are taken by
// running it.

export interface Listing {
  id: string;
  /** The name it is saved under on the cover tape. */
  tape: string;
  title: string;
  kicker: string;
  byline: string;
  intro: string[];
  notes: string[];
  keys?: string;
  source: string;
  /** How to take the photograph: how long to run, and what to type when asked. */
  photo: { seconds: number; inputs?: string[]; held?: string };
}

export const LISTINGS: Listing[] = [
  {
    id: 'seaside',
    tape: 'SEASIDE',
    title: 'Seaside',
    kicker: 'Graphics',
    byline: 'Priya Shah, 14, Lowestoft',
    intro: [
      'Priya sent us this postcard from the end of the pier, drawn line by line with the Linnet’s PLOT, DRAW, CIRCLE, and FILL. Every wave is in a different place each time you run it.',
      'Watch it draw: you can see the sun’s reflection laid down a stripe at a time before the waves go over it.',
    ],
    notes: [
      'Line 30 draws the sun’s outline and FILL floods the inside.',
      'Lines 50 to 70 narrow the reflection as it comes towards you.',
      'Lines 120 to 150 build the boat out of horizontal strokes, which never leak the way FILL can.',
      'PAUSE 0 at the end holds the picture until you press a key.',
    ],
    source: `10 REM SEASIDE BY PRIYA SHAH
20 PAPER 9: BORDER 9: CLS
30 INK 14: CIRCLE 244,52,20: FILL 244,52
40 INK 1: BOX 0,118,319,199
50 INK 14: FOR Y=121 TO 165 STEP 4
60 W=28-(Y-121)/2: PLOT 244-W,Y: DRAW 244+W,Y
70 NEXT Y
80 INK 7: FOR Y=124 TO 196 STEP 6
90 FOR X=RND(24) TO 319 STEP 28+RND(20)
100 PLOT X,Y: DRAW X+4+Y/30,Y
110 NEXT X: NEXT Y
120 INK 2: FOR Y=118 TO 128
130 PLOT 66+(Y-118),Y: DRAW 126-(Y-118),Y: NEXT Y
140 INK 15: FOR Y=66 TO 114: PLOT 98,Y: DRAW 98+(Y-66)/2,Y: NEXT Y
150 INK 7: FOR Y=74 TO 114: PLOT 93,Y: DRAW 93-(Y-74)/2,Y: NEXT Y
160 INK 0: PLOT 96,117: DRAW 96,60
170 FOR G=1 TO 6: X=RND(180)+16: Y=RND(40)+22
180 PLOT X,Y: DRAW X+4,Y-3: DRAW X+8,Y: DRAW X+12,Y-3: DRAW X+16,Y
190 NEXT G
200 INK 1: LOCATE 1,1: PRINT "WISH YOU WERE HERE!"
210 PAUSE 0`,
    photo: { seconds: 6 },
  },
  {
    id: 'moonlander',
    tape: 'MOONLANDER',
    title: 'Moonlander',
    kicker: 'Game of the week',
    byline: 'Tom Barrow, 15, Bury St Edmunds',
    intro: [
      'Bring the lander down on the yellow pad before your fuel runs out. Hold SPACE to fire the engine and use Z and X to drift left and right.',
      'Come in too fast, too far sideways, or anywhere but the pad and it all ends in a ring of fire. Tom says his best landing used 41 units of fuel. Can you beat him?',
    ],
    notes: [
      'INKEY$ reads the key you are holding at that moment, so the engine fires for as long as SPACE stays down.',
      'Line 220 uses POINT to look at the colour just under the lander: grey is rock, yellow is the pad.',
      'The subroutine at 400 draws the lander. Drawing it again in black, the paper colour, rubs it out.',
      'PAUSE 1 in line 210 waits for the television to finish its picture, so the lander never flickers.',
    ],
    keys: 'SPACE fires the engine · Z and X drift left and right',
    source: `10 REM MOONLANDER BY TOM BARROW
20 PAPER 0: BORDER 0: CLS: RANDOMIZE
30 INK 15: FOR S=1 TO 40: PLOT RND(320)-1,RND(150)-1: NEXT S
40 G=184: P=RND(200)+40
50 INK 8: PLOT 0,G-RND(20)
60 FOR X=8 TO 320 STEP 8
70 H=G-RND(28): IF X>P-8 AND X<P+40 THEN H=G
80 DRAW X,H: NEXT X: FILL 0,199
90 INK 14: BOX P,G,P+24,G+2
100 X=16: Y=14: U=.7: V=0: F=300
110 INK 7: LOCATE 0,0: PRINT "FUEL ";F;"  ";
120 LOCATE 0,28: PRINT "SPEED ";INT(V*10);"  ";
130 K$=INKEY$
140 IF K$=" " AND F>0 THEN V=V-.07: F=F-1: SOUND 3,-4,2,10
150 IF K$="Z" THEN U=U-.02
160 IF K$="X" THEN U=U+.02
170 V=V+.025: INK 0: GOSUB 400
180 X=X+U: Y=Y+V: IF X<0 THEN X=0
190 IF X>310 THEN X=310
200 INK 15: GOSUB 400
210 PAUSE 1
220 T=POINT(X+4,Y+6): IF T<>8 AND T<>14 THEN 110
230 IF T=14 AND V<.6 AND ABS(U)<.4 THEN 300
240 FOR I=1 TO 24: INK 2+4*(RND(4)-1)
250 CIRCLE X+4,Y,I: SOUND 3,6-I/2,2,12: NEXT I
260 INK 2: LOCATE 10,16: PRINT "CRASHED": GOTO 330
300 INK 12: LOCATE 10,12: PRINT "PERFECT LANDING!"
310 PLAY "T150O5L8CEG>C4"
320 LOCATE 12,12: PRINT "FUEL LEFT ";F
330 INK 7: LOCATE 15,8: PRINT "PRESS A KEY TO FLY AGAIN"
340 PAUSE 0: GOTO 20
400 PLOT X,Y+5: DRAW X+2,Y+2: DRAW X+6,Y+2: DRAW X+8,Y+5
410 PLOT X+2,Y+2: DRAW X+2,Y-2: DRAW X+4,Y-4: DRAW X+6,Y-2: DRAW X+6,Y+2
420 RETURN`,
    photo: { seconds: 1.6 },
  },
  {
    id: 'greensleeves',
    tape: 'GREENSLEEVES',
    title: 'Greensleeves in three parts',
    kicker: 'Music',
    byline: 'Alan Mercer, Kendal',
    intro: [
      'Mr Mercer teaches music and has arranged the old tune for all three of the Linnet’s voices: the melody on top, a middle part, and a bass. The words come up as each phrase begins.',
      'The tune is kept in DATA a phrase at a time, so a phrase that comes round again is only typed once.',
    ],
    notes: [
      'PLAY takes up to three strings, one for each voice. In them, O sets the octave, a number after a note sets its length (4 is a crotchet), a dot makes it half as long again, and # sharpens it.',
      'Lines 70 to 80 read the five phrases into arrays, and the pairs at 400 to 470 say which phrase comes next and what is sung.',
      'PLAY waits for the phrase before to finish playing, so the words land on time.',
    ],
    source: `10 REM GREENSLEEVES IN THREE PARTS
20 REM ARRANGED BY ALAN MERCER
30 PAPER 7: BORDER 4: CLS: INK 2
40 FOR I=0 TO 39: LOCATE 0,I: PRINT CHR$(148);: LOCATE 24,I: PRINT CHR$(148);: NEXT I
45 FOR I=1 TO 23: LOCATE I,0: PRINT CHR$(148);: LOCATE I,39: PRINT CHR$(148);: NEXT I
50 INK 1: LOCATE 2,14: PRINT "GREENSLEEVES"
60 INK 8: LOCATE 3,10: PRINT "TRADITIONAL, C.1580"
70 DIM M$(5),H$(5),B$(5)
80 FOR I=1 TO 5: READ M$(I),H$(I),B$(I): NEXT I
90 PLAY "T144V13L4","T144V8L4","T144V11L4"
100 PLAY "O4A","R","R"
110 FOR P=1 TO 8: READ N,L$
120 PLAY M$(N),H$(N),B$(N)
130 INK 4: LOCATE 4+P*2,3: PRINT L$
140 NEXT P
150 INK 8: LOCATE 22,6: PRINT "PRESS A KEY TO HEAR IT AGAIN"
160 PAUSE 0: RUN
200 DATA "O5C2D4E4.F8E4D2O4B4G4.A8B4"
210 DATA "O4C2E4E2G4O3B2O4D4O3G2B4"
220 DATA "O2A2.O3C2.O2G2.E2."
230 DATA "O5C2O4A4A4.G#8A4B2G#4E2A4"
240 DATA "O4C2E4C2E4O3G#2B4O4C2E4"
250 DATA "O2A2.A2.E2.A2."
260 DATA "O5C4.O4B8A4G#4.F#8G#4A2."
270 DATA "O4C2E4O3G#2B4O4C2."
280 DATA "O2A2.E2.A2."
290 DATA "O5G2.G4.F#8E4D2O4B4G4.A8B4"
300 DATA "O4E2G4O3B2O4D4O3B2O4D4O3G2B4"
310 DATA "O3C2.O2G2.G2.E2."
320 DATA "O5C2O4A4A4.G#8A4B2G#4E2."
330 DATA "O4C2E4C2E4O3G#2B4G#2."
340 DATA "O2A2.A2.E2.E2."
400 DATA 1,"ALAS, MY LOVE, YOU DO ME WRONG"
410 DATA 2,"TO CAST ME OFF DISCOURTEOUSLY,"
420 DATA 1,"FOR I HAVE LOVED YOU WELL AND LONG,"
430 DATA 3,"DELIGHTING IN YOUR COMPANY."
440 DATA 4,"GREENSLEEVES WAS ALL MY JOY,"
450 DATA 5,"GREENSLEEVES WAS MY DELIGHT,"
460 DATA 4,"GREENSLEEVES WAS MY HEART OF GOLD,"
470 DATA 3,"AND WHO BUT MY LADY GREENSLEEVES?"`,
    photo: { seconds: 3 },
  },
  {
    id: 'typist',
    tape: 'TYPIST',
    title: 'Touch typist',
    kicker: 'Education',
    byline: 'Mrs J. Pritchard, Swindon',
    intro: [
      'After typing in a few of our listings you should be getting quick. Mrs Pritchard’s program will tell you exactly how quick: copy the sentence, press RETURN, and it gives you your speed in words a minute and counts your mistakes.',
      'She uses it with her secretarial class. Forty words a minute without a mistake earns a gold star.',
    ],
    notes: [
      'TIME counts in fiftieths of a second from the moment the Linnet is switched on. Line 70 takes it before and after your answer.',
      'A word is counted as five letters, the way typing teachers count it.',
      'Line 80 starts the mistakes with the difference in length, then line 90 compares the two sentences letter by letter with MID$.',
    ],
    source: `10 REM TOUCH TYPIST BY J. PRITCHARD
20 PAPER 7: INK 1: BORDER 3: CLS
30 PRINT "TOUCH TYPIST": PRINT
40 READ S$: IF S$="END" THEN RESTORE: GOTO 40
50 PRINT "COPY THIS, THEN PRESS RETURN:": PRINT
60 INK 2: PRINT S$: INK 1: PRINT
70 T=TIME: INPUT "";A$: T=(TIME-T)/50
80 E=ABS(LEN(A$)-LEN(S$))
90 FOR I=1 TO LEN(S$): IF MID$(S$,I,1)<>MID$(A$,I,1) THEN E=E+1
100 NEXT I
110 W=INT(LEN(S$)/5/(T/60)+.5)
120 PRINT: PRINT "TIME ";INT(T*10)/10;" SECONDS"
130 PRINT "SPEED ";W;" WORDS A MINUTE"
140 PRINT "MISTAKES ";E
150 IF E=0 AND W>=40 THEN INK 4: PRINT: PRINT "A GOLD STAR!": PLAY "T180O5L16CEGCEG>C4"
160 INK 1: PRINT: PRINT "PRESS A KEY FOR ANOTHER"
170 PAUSE 0: CLS: GOTO 30
200 DATA "THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG"
210 DATA "PACK MY BOX WITH FIVE DOZEN LIQUOR JUGS"
220 DATA "SPHINX OF BLACK QUARTZ, JUDGE MY VOW"
230 DATA "HOW VEXINGLY QUICK DAFT ZEBRAS JUMP"
240 DATA "END"`,
    photo: { seconds: 2, inputs: ['THE QUICK BROWN FOX JUMPS OVER THE LAZY DGO'] },
  },
];

export interface OneLiner {
  tape: string;
  title: string;
  byline: string;
  blurb: string;
  source: string;
  photo: { seconds: number };
}

export const ONE_LINERS: OneLiner[] = [
  {
    tape: 'MAZE',
    title: 'Maze',
    byline: 'Gary Lin, 11, Hull',
    blurb: 'A maze that never ends, one random diagonal at a time.',
    source: `10 PRINT CHR$(143+RND(2));: GOTO 10`,
    photo: { seconds: 3 },
  },
  {
    tape: 'STRINGS',
    title: 'String art',
    byline: 'Helen Ward, 13, Aberdeen',
    blurb: 'Straight lines only, and the curves draw themselves.',
    source: `10 CLS: FOR I=0 TO 160 STEP 4: INK 9+I/4 MOD 6: PLOT I*2,0: DRAW 0,199-I*1.2: PLOT 319-I*2,199: DRAW 319,I*1.2: NEXT I`,
    photo: { seconds: 6 },
  },
  {
    tape: 'CHIMES',
    title: 'Wind chimes',
    byline: 'Sam Okafor, 12, Croydon',
    blurb: 'Five notes that can never sound wrong together, each one a coloured bead.',
    source: `10 N=VAL(MID$("02479",RND(5),1)): SOUND 0,N+12*(RND(2)-1),8: INK N+5: PRINT CHR$(146);: GOTO 10`,
    photo: { seconds: 3 },
  },
];

/** What the starter box tells a new owner to type. */
export const FIRST_PROGRAM = `10 PRINT "HELLO ";
20 GOTO 10`;

/** Every program on the cover tape, by the name LOAD knows it by. */
export function coverTape(): Map<string, string> {
  const m = new Map<string, string>();
  for (const l of LISTINGS) m.set(l.tape, l.source);
  for (const o of ONE_LINERS) m.set(o.tape, o.source);
  return m;
}
