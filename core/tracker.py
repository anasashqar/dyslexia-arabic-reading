"""Bayesian Knowledge Tracing (Corbett & Anderson, 1994) implemented in pure Python/NumPy.

Tracks per-student skill mastery over reading and behavioral drills, controls
adaptive scaffolding withdrawal, and raises non-diagnostic specialist-referral flags
when repeated low mastery persists across multiple sessions.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Literal

SupportLevel = Literal["high", "medium", "low"]


@dataclass
class BKTParams:
    """Standard four-parameter BKT configuration for a skill."""

    p_init: float = 0.25
    p_transit: float = 0.18
    p_slip: float = 0.12
    p_guess: float = 0.20


@dataclass
class SkillState:
    """Mutable mastery state for one student on one skill."""

    skill_id: str
    p_known: float = 0.25
    attempts: int = 0
    sessions_seen: int = 0
    last_session_id: str | None = None
    history: List[int] = field(default_factory=list)

    @property
    def mastered(self) -> bool:
        return self.p_known >= 0.85

    @property
    def support_level(self) -> SupportLevel:
        """Gradual scaffolding withdrawal tied directly to mastery probability."""
        if self.p_known < 0.45:
            return "high"
        if self.p_known < 0.78:
            return "medium"
        return "low"

    @property
    def referral_flag(self) -> bool:
        """Non-diagnostic flag when persistent struggle spans >=2 sessions & >=6 trials."""
        return self.sessions_seen >= 2 and self.attempts >= 6 and self.p_known < 0.45


class SkillTracker:
    """Manages BKT updates and parameter fitting across reading/phonological skills."""

    def __init__(self, default_params: BKTParams | None = None) -> None:
        self.default_params = default_params or BKTParams()
        self.skill_params: Dict[str, BKTParams] = {}
        self.states: Dict[str, SkillState] = {}

    def _params_for(self, skill_id: str) -> BKTParams:
        return self.skill_params.get(skill_id, self.default_params)

    def get_state(self, skill_id: str) -> SkillState:
        if skill_id not in self.states:
            p = self._params_for(skill_id)
            self.states[skill_id] = SkillState(skill_id=skill_id, p_known=p.p_init)
        return self.states[skill_id]

    def update(self, skill_id: str, correct: bool, session_id: str = "s1") -> SkillState:
        """Apply one Bayesian observation step followed by learning transition."""
        p = self._params_for(skill_id)
        st = self.get_state(skill_id)
        prior = min(max(st.p_known, 1e-6), 1.0 - 1e-6)

        if correct:
            num = prior * (1.0 - p.p_slip)
            den = num + (1.0 - prior) * p.p_guess
        else:
            num = prior * p.p_slip
            den = num + (1.0 - prior) * (1.0 - p.p_guess)

        posterior = num / max(den, 1e-9)
        st.p_known = posterior + (1.0 - posterior) * p.p_transit
        st.attempts += 1
        st.history.append(1 if correct else 0)
        if st.last_session_id != session_id:
            st.sessions_seen += 1
            st.last_session_id = session_id
        return st

    def predict_correct(self, skill_id: str) -> float:
        """Expected probability of a correct response on the next opportunity."""
        p = self._params_for(skill_id)
        st = self.get_state(skill_id)
        return st.p_known * (1.0 - p.p_slip) + (1.0 - st.p_known) * p.p_guess

    @staticmethod
    def fit_params(sequences: Iterable[List[int]]) -> BKTParams:
        """Fit BKT parameters via coarse-to-fine grid search minimizing log-loss."""
        seqs = [s for s in sequences if len(s) >= 2]
        if not seqs:
            return BKTParams()

        import math

        best_loss = float("inf")
        best = BKTParams()
        for p_init in (0.15, 0.25, 0.40):
            for p_transit in (0.10, 0.20, 0.30):
                for p_slip in (0.08, 0.15):
                    for p_guess in (0.15, 0.25):
                        loss = 0.0
                        n = 0
                        for seq in seqs:
                            pk = p_init
                            for obs in seq:
                                pred = min(max(pk * (1 - p_slip) + (1 - pk) * p_guess, 1e-6), 1 - 1e-6)
                                loss -= obs * math.log(pred) + (1 - obs) * math.log(1 - pred)
                                n += 1
                                num = pk * ((1 - p_slip) if obs else p_slip)
                                den = num + (1 - pk) * (p_guess if obs else (1 - p_guess))
                                post = num / max(den, 1e-9)
                                pk = post + (1 - post) * p_transit
                        avg = loss / max(n, 1)
                        if avg < best_loss:
                            best_loss = avg
                            best = BKTParams(p_init=p_init, p_transit=p_transit, p_slip=p_slip, p_guess=p_guess)
        return best
