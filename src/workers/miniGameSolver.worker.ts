import { estimateKomiWinChance } from "../domain/logic/komiSolver";
import type { MiniGameSolverReply, MiniGameSolverRequest } from "../domain/logic/miniGameSolverClient";
import { analyzePortauMoves } from "../domain/logic/portauSolver";

const workerScope = self as unknown as {
    onmessage: ((event: MessageEvent<MiniGameSolverRequest>) => void) | null;
    postMessage: (message: MiniGameSolverReply) => void;
};

workerScope.onmessage = ({ data: request }) => {
    const { id, kind } = request;
    try {
        if (kind === "komi") {
            workerScope.postMessage({ id, kind, estimate: estimateKomiWinChance(request.position, request.firstMove, request.difficulty) });
        } else {
            workerScope.postMessage({ id, kind, evaluations: analyzePortauMoves(request.input, request.samples) });
        }
    } catch (error) {
        workerScope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
};
