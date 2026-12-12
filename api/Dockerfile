FROM python:3.12-slim

# Set the working directory inside the container
WORKDIR /app

# Make the app package importable for Alembic and Uvicorn
ENV PYTHONPATH=/app

# Copy only requirements.txt first to leverage Docker cache for dependencies
COPY requirements.txt .

# Install dependencies from requirements.txt before copying the rest of the code
RUN pip install --no-cache-dir -r requirements.txt

# Copy the rest of the application code into the container
COPY . .

# Expose the port the app runs on
EXPOSE 8080

# Apply migrations, then serve.
CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 8080 --workers 1"]
