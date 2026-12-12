from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    db_host: str = "localhost"
    db_port: int = 3306
    db_user: str = "root"
    db_password: str = "root"
    db_name: str = "app"
    database_url: str | None = None  # overrides the DB_* values when set
    test_mode: bool = False
    ai_provider: str = "mock"

    # Returned by GET /api/v1/healthz.
    canary: str = "change-me"

    @property
    def sqlalchemy_url(self) -> str:
        if self.database_url:
            return self.database_url
        return f"mysql+pymysql://{self.db_user}:{self.db_password}@{self.db_host}:{self.db_port}/{self.db_name}"


settings = Settings()
