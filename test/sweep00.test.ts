// @ts-nocheck
import { suite } from './sweep.shared';
suite([{"t": "Switch, 4-stud gap, left, with its R32 curve", "fast": 1, "o": {}}, {"t": "Narrow-gauge switch R84 left to a parallel track", "fast": 1, "o": {}}, {"n": "triple c2+c1+c3+c4+c5", "t": "Modular triple crossover R40", "fast": 1, "edges": 1, "o": {"splitTrack": "lengths"}, "expert": {"cutPaths": [{"id": "c2", "pts": [[-24, 31], [24, 31]]}, {"id": "c1", "pts": [[-24, 17], [24, 17]]}, {"id": "c3", "pts": [[-16, 17], [-16, 31]]}, {"id": "c4", "pts": [[0, 17], [0, 31]]}, {"id": "c5", "pts": [[16, 17], [16, 31]]}]}}]);
