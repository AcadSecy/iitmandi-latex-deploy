FROM mcr.microsoft.com/playwright/python:v1.52.0-noble
RUN pip install --no-cache-dir --break-system-packages playwright==1.52.0 pypdf==5.1.0
