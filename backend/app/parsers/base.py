"""Base interfaces and normalized data structures for robotics log parsers."""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime
from typing import Callable, Generator, List, Optional


@dataclass
class NormalizedLog:
    """Normalized robotics log statement."""

    timestamp_ns: int
    timestamp: datetime
    level: str  # Standardized: DEBUG, INFO, WARN, ERROR, FATAL
    component: str
    message: str
    record_hash: str
    source_ref: str  # E.g. "line:42"
    clock_source: str = "wall_utc"  # "wall_utc" or "missing"
    robot_id: Optional[str] = None
    raw_timestamp: Optional[str] = None


@dataclass
class NormalizedTelemetry:
    """Normalized time-series telemetry metric point."""

    timestamp_ns: int
    timestamp: datetime
    metric_name: str
    metric_value: float
    unit: str
    topic_name: str = "/telemetry"
    robot_id: Optional[str] = None
    payload: Optional[str] = None


class BaseLogParser(ABC):
    """Abstract base class for all streaming robotics log parsers."""

    @abstractmethod
    def parse(
        self,
        file_path: str,
        file_id: int | str,
        robot_id_override: Optional[str] = None,
        cancel_check: Optional[Callable[[], bool]] = None,
    ) -> Generator[List[NormalizedLog], None, None]:
        """Stream log records from file_path, yielding batches of NormalizedLog.

        Implementations MUST read files iteratively (line-by-line or chunk-by-chunk)
        and NEVER load the entire raw file into memory with file.read().
        """
        pass
