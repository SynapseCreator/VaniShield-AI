
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "VaniShield AI"
    API_VERSION: str = "1.0.0"
    FRONTEND_URL: str = "http://localhost:5173"
    MAX_UPLOAD_SIZE_MB: int = 20
    LOCAL_CALL_ACCESS_CODE: str = ""
    LOCAL_CALL_ADMIN_CODE: str = ""

    GROQ_API_KEY: str = ""

    EXOTEL_ACCOUNT_SID: str = ""
    EXOTEL_API_KEY: str = ""
    EXOTEL_API_TOKEN: str = ""
    EXOTEL_CALLER_ID: str = ""
    EXOTEL_BASE_URL: str = "https://api.exotel.com"
    EXOTEL_STREAM_TOKEN: str = ""

    SUPABASE_URL: str = ""
    SUPABASE_SERVICE_KEY: str = ""
    SUPABASE_ANON_KEY: str = ""
    CALL_ALLOWED_USER_IDS: str = ""
    SUPABASE_BUCKET: str = "call-recordings"
    
    CALL_LAUNCH_TOKEN: str = ""
    EXOTEL_STREAM_BASE_URL: str = ""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )


settings = Settings()
